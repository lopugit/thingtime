import assert from 'node:assert/strict';
import test from 'node:test';
import { withProgramRequest } from '../timeline/mutationContext';
import { TIMELINE_SNAPSHOT_PARTS_ADAPTER } from '../../../timeline/snapshotParts';
import { splitTimelineEvent } from '../../../timeline/records';
import { packTimelineEntry, packTimelineLink } from '../timeline/envelope';
import { accessRowsOf } from './appConsent';
import { approvalContent, approvalHash, approveContent, firstQuestion, isBuiltIn, keepApproval, readApproval as readIn, savesAsApprover } from './contentApproval';

type Json = Record<string, any>;
const OWNER = 'owner', EDITOR = 'editor', READER = 'reader', COMPONENT_OWNER = 'maker';

/** The parts of a collection that the approval uses. */
const collection = (...rows: Json[]) => {
	const value = (row: Json, path: string) => path.split('.').reduce<any>((at, key) => at?.[key], row);
	const matches = (row: Json, query: Json) => Object.entries(query).every(([path, wanted]) => {
		const held = value(row, path);
		if (wanted && typeof wanted === 'object' && '$ne' in wanted) return held !== wanted.$ne;
		if (wanted && typeof wanted === 'object' && '$in' in wanted) return wanted.$in.some((item: unknown) => (Array.isArray(held) ? held.includes(item) : held === item));
		return Array.isArray(held) ? held.includes(wanted) : held === wanted;
	});
	const put = (row: Json, fields: Json = {}) => {
		for (const [path, next] of Object.entries(fields)) {
			const keys = path.split('.'), last = keys.pop()!;
			keys.reduce((at, key) => (at[key] ??= {}), row)[last] = next;
		}
	};
	const reads: string[] = [];
	return {
		rows, reads,
		findOne: async (query: Json) => (reads.push('one'), structuredClone(rows.find((row) => matches(row, query)) ?? null)),
		find: (query: Json, options: Json = {}) => (reads.push(options.session ? 'many in the transaction' : 'many'), (async function* () { yield* rows.filter((row) => matches(row, query)); })()),
		updateOne: async (query: Json, update: Json, options: Json = {}) => {
			let row = rows.find((item) => matches(item, query));
			if (!row && options.upsert) { rows.push((row = {})); put(row, query); put(row, update.$setOnInsert); }
			if (row) put(row, update.$set);
			return { matchedCount: row ? 1 : 0 };
		}
	};
};
const approvals = (things: { rows: Json[] }) => things.rows.filter((row) => row.crystal?.family === 'approval');

let events = 0;
/** One change in the history of a Thing, stored the way Thingtime stores it. */
const change = (doc: Json, actorId: string, before: Json | null, after: Json | null, fields: Json = {}): Json[] => {
	const id = fields.id ?? `event-${++events}`, at = '2026-12-25T00:00:00.000Z';
	const side = (crystal: Json | null) => crystal && { adapter: 'thing-content', version: 1, value: { thingtime: doc.thingtime, crystal, extended: null, tags: [], acl: ['tt:user'], folderId: null, targetId: null, geo: null } };
	const event = { formatVersion: 1, id, ownerId: doc.ownerId, thingId: doc.shareId, branchId: 'main', parentIds: doc.timelineHeadId ? [doc.timelineHeadId] : [], operationId: id, actorId, source: 'api', clientId: null, occurredAt: at,
		mode: 'revision', operation: before ? 'update' : 'create', label: 'Edited Thing', before: side(before), after: side(after), dependencies: [], ...fields };
	doc.timelineHeadId = id;
	return [
		{ shareId: `row-${id}`, ownerId: doc.ownerId, targetId: doc.shareId, thingtime: ['timeline-event'], ...packTimelineEntry({ event, receipt: { formatVersion: 1, eventId: id, ownerId: doc.ownerId, position: events, acceptedAt: at } } as any) },
		...splitTimelineEvent(event as any).links.map((link) => ({ shareId: link.id, ownerId: doc.ownerId, targetId: `row-${id}`, thingtime: ['timeline-link'], crystal: { linkKind: link.relation }, ...packTimelineLink(link) }))
	];
};
const page = (crystal: Json = { name: 'Page', blocks: [] }, fields: Json = {}): any => ({ shareId: 'page', ownerId: OWNER, thingtime: ['webpage'], crystal, acl: ['tt:user'], updatedAt: new Date(1000), ...fields });
const action = (crystal: Json = {}): any => ({ shareId: 'act', ownerId: OWNER, thingtime: ['action'], crystal: { name: 'Go', category: 'general', actionKey: 'go', version: 1, steps: [{ op: 'return', value: 1 }], ...crystal } });

/** Reads the approval of a document that is saved as it is. */
const readApproval = (things: ReturnType<typeof collection>, doc: any, approverId: string) => {
	const at = things.rows.findIndex((row) => row.shareId === doc.shareId);
	if (at < 0) things.rows.push(doc); else things.rows[at] = doc;
	return readIn(things, doc, approverId, (work) => work(undefined));
};
/** The owner approves what the screen showed them. */
const approve = (things: any, shown: any, session?: string) => approveContent(things, shown, approvalHash(shown), OWNER, session);
const own = { own: true }, matched = { own: true, matched: true }, others = { own: false };
const approved = { approved: true, settled: true }, pending = { approved: false, settled: false };

test('the hash covers the whole content, whatever the order of its fields', () => {
	const first = page({ name: 'Page', blocks: [{ id: 'a', type: 'text', text: 'One' }] });
	assert.equal(approvalHash(first), approvalHash(page({ blocks: [{ text: 'One', type: 'text', id: 'a' }], name: 'Page' })));
	assert.equal(approvalHash(page({ ...first.crystal, notes: undefined })), approvalHash(page({ ...first.crystal, notes: null })), 'as MongoDB keeps it');
	assert.notEqual(approvalHash(first), approvalHash(page({ name: 'Page', blocks: [{ id: 'a', type: 'text', text: 'Two' }] })));
	assert.notEqual(approvalHash(first), approvalHash(page({ ...first.crystal, name: 'Other' })));
	assert.notEqual(approvalHash(first), approvalHash(page(first.crystal, { thingtime: ['component'] })), 'the kind belongs to it');
});

test('the hash of an Action is everything but its title and description', () => {
	for (const display of [{ name: 'Start' }, { description: 'Starts' }]) assert.equal(approvalHash(action()), approvalHash(action(display)));
	for (const program of [{ actionKey: 'start' }, { version: 2 }, { steps: [] }, { inputs: [{ name: 'x' }] }, { capabilities: [{ op: 'actions.invoke', actions: ['a'] }] }, { runtime: 'browser' }, { limits: {} }, { expressionLimits: { nodes: 1 } }, { appData: true }, { later: 1 }])
		assert.notEqual(approvalHash(action()), approvalHash(action(program)), JSON.stringify(program));
});

test('built-in means owned by Thingtime, not named like it', async () => {
	assert.equal(isBuiltIn(page(undefined, { ownerId: 'system' })), true);
	assert.deepEqual(await readApproval(collection(), page(undefined, { ownerId: 'system' }), OWNER), approved);
	const copy = page({ name: 'Button', componentKey: 'button', builtIn: true, ownerId: 'system' }, { shareId: 'component-button', ownerId: EDITOR, thingtime: ['component'] });
	assert.equal(isBuiltIn(copy), false);
	assert.deepEqual(await readApproval(collection(), copy, OWNER), pending);
});

test('whose save counts as the approver', () => {
	const all = { tokenId: 't', onlyCreatedThings: false, visibility: 'all' as const };
	const saves = (pat: Json | null, fields: Json = {}) => savesAsApprover({ viewer: { id: OWNER, ...(pat ? { pat: { ...all, ...pat } } : {}) } as any, ownerId: OWNER, writer: { actorId: OWNER, source: 'api' }, limited: false, browser: false, ...fields });
	const agent = { scopes: ['things', 'actions.run'] };
	assert.equal(saves(null), true, 'a full session');
	assert.equal(saves(null, { browser: true }), true, 'a full session saves a browser Action');
	assert.equal(saves(agent), true, 'a token that could run it');
	assert.equal(saves(agent, { browser: true }), false, 'no token can run a browser Action');
	assert.equal(saves({ scopes: ['things'] }), false, 'a token that could not run it');
	assert.equal(saves({ scopes: ['things', 'actions'] }), false, 'the run permission is exact');
	assert.equal(saves({}), false, 'a token without a list of permissions');
	assert.equal(saves(agent, { limited: true }), false, 'a token with a limit');
	assert.equal(saves(null, { limited: true }), false, 'an app that holds only its own data');
	assert.equal(saves(null, { viewer: { id: EDITOR }, writer: { actorId: EDITOR, source: 'api' } }), false, 'another account, a Character or a temporary account');
	assert.equal(saves(null, { writer: { actorId: EDITOR, source: 'action' } }), false, 'work that another person started');
	assert.equal(saves(null, { writer: { actorId: OWNER, source: 'action' } }), false, 'work of an Action');
	assert.equal(saves(null, { writer: { actorId: OWNER, source: 'ai' } }), true, 'a chat that saves for its owner');
	assert.equal(saves(null, { viewer: null }), false, 'a save that names nobody');
	assert.equal(withProgramRequest(() => saves(null)), false, 'a request of a browser Action');
});

test('without a row: a history that only the owner wrote is approved once and kept', async () => {
	const doc = page(), things = collection(...change(doc, OWNER, null, { name: 'First' }), ...change(doc, OWNER, { name: 'First' }, doc.crystal));
	assert.deepEqual(await readApproval(things, doc, OWNER), approved);
	assert.equal(approvals(things).length, 1);
	assert.equal(approvals(things)[0].crystal.everChangedByOthers, false);
	things.reads.length = 0;
	assert.deepEqual(await readApproval(things, doc, OWNER), approved);
	assert.deepEqual(things.reads, ['one'], 'the history is read once');
});

test('without a row: another person, the system, a move and a title', async () => {
	const read = async (doc: any, ...rows: Json[][]) => (await readApproval(collection(...rows.flat()), doc, OWNER)).approved;
	const first = { name: 'First' };
	let doc = page();
	const made = () => change((doc = page()), OWNER, null, first);
	assert.equal(await read(doc, made(), change(doc, EDITOR, first, doc.crystal)) , false, 'another person');
	let rows = [made(), change(doc, EDITOR, first, { name: 'Else' }), change(doc, OWNER, { name: 'Else' }, doc.crystal)];
	assert.equal(await read(doc, ...rows), false, 'another person, at any time');
	rows = [change((doc = page()), EDITOR, null, doc.crystal)];
	assert.equal(await read(doc, ...rows), false, 'made by another person');
	rows = [made(), change(doc, 'job', first, doc.crystal, { source: 'system' })];
	assert.equal(await read(doc, ...rows), false, 'the system');
	rows = [change((doc = page()), OWNER, null, doc.crystal), change(doc, EDITOR, doc.crystal, doc.crystal)];
	assert.equal(await read(doc, ...rows), true, 'the same content');
	const place = (folderId: string | null) => ({ adapter: 'folder-placement', version: 1, value: { folderId } });
	rows = [change((doc = page()), OWNER, null, doc.crystal), change(doc, EDITOR, null, null, { operation: 'update', before: place(null), after: place('f') })];
	assert.equal(await read(doc, ...rows), true, 'a move');
	rows = [change((doc = page()), OWNER, null, doc.crystal), change(doc, EDITOR, doc.crystal, { name: 'Draft' }, { mode: 'draft', source: 'client' })];
	doc.timelineHeadId = 'event-' + (events - 1);
	assert.equal(await read(doc, ...rows), true, 'a draft');
	for (const id of ['version-copy-1', 'restore-created-1']) {
		rows = [change((doc = page()), OWNER, null, doc.crystal, { id })];
		assert.equal(await read(doc, ...rows), false, 'a copy that a restore made');
	}
	for (const [version, wanted] of [[1, true], [2, false]] as const) {
		doc = action({ version });
		rows = [change(doc, OWNER, null, action().crystal), change(doc, EDITOR, action().crystal, { ...doc.crystal, name: 'Start' })];
		doc.crystal.name = 'Start';
		assert.equal(await read(doc, ...rows), wanted, wanted ? 'the title of an Action' : 'the version of an Action');
	}
});

test('without a row: an incomplete history asks when somebody else may edit now', async () => {
	const editable = ['tt:custom', `tt:user/${EDITOR}/write`];
	const cases: Record<string, (doc: Json) => Json[]> = {
		'no history': () => [],
		'no beginning': (doc) => change(doc, OWNER, { name: 'First' }, doc.crystal),
		'no latest version': (doc) => { const made = change(doc, OWNER, null, doc.crystal); doc.timelineHeadId = 'elsewhere'; return made; },
		'a missing version': (doc) => { const made = change(doc, OWNER, null, { name: '1' }); change(doc, OWNER, { name: '1' }, { name: '2' }); return [...made, ...change(doc, OWNER, { name: '2' }, doc.crystal)]; },
		'other content than the latest version': (doc) => change(doc, OWNER, null, { name: 'First' }),
		'a version that cannot be read': (doc) => { const [event, ...links] = change(doc, OWNER, null, doc.crystal); return [{ ...event, secure: null }, ...links]; }
	};
	for (const [name, rows] of Object.entries(cases)) {
		const alone = page(), shared = page(undefined, { acl: editable }), things = collection(...rows(alone));
		assert.deepEqual(await readApproval(things, alone, OWNER), approved, name);
		assert.equal(approvals(things)[0].crystal.incomplete, true, name);
		assert.deepEqual(await readApproval(collection(...rows(shared)), shared, OWNER), pending, `${name}, with an editor`);
	}
	for (const acl of [['tt:all'], ['tt:custom', `tt:user/${READER}`], [`tt:user/${READER}/comment`], [`-tt:user/${EDITOR}/write`], [`tt:user/${OWNER}/write`]]) assert.equal((await readApproval(collection(), page(undefined, { acl }), OWNER)).approved, true, acl.join());
	// Large content is stored in parts, which are not put together to compare it.
	const parts = (doc: any) => change(doc, OWNER, null, null, { id: 'large', after: { adapter: TIMELINE_SNAPSHOT_PARTS_ADAPTER, version: 1, value: { eventId: 'large', side: 'after', partCount: 1, characters: 9, bytes: 9, retainedBytes: 9, sha256: 'a'.repeat(64) } } });
	const large = page(), lent = page(undefined, { acl: editable }), held = collection(...parts(large));
	assert.deepEqual(await readApproval(held, large, OWNER), approved);
	assert.equal(approvals(held)[0].crystal.incomplete, true);
	assert.deepEqual(await readApproval(collection(...parts(lent)), lent, OWNER), pending);
	const former = page();
	assert.deepEqual(await readApproval(collection(...change(former, EDITOR, { name: 'First' }, former.crystal)), former, OWNER), pending, 'a change of another person wins over an incomplete history');
});

test("another account's document needs its reader's own approval and gets no row without one", async () => {
	const doc = page({ name: 'Card' }, { shareId: 'card', ownerId: COMPONENT_OWNER, thingtime: ['component'], updatedAt: new Date(2000) });
	const things = collection(...change(doc, COMPONENT_OWNER, null, doc.crystal));
	assert.deepEqual(await readApproval(things, doc, OWNER), pending);
	assert.equal(approvals(things).length, 0);
	assert.equal(await approve(things, doc), true);
	assert.deepEqual(await readApproval(things, doc, OWNER), approved);
	assert.deepEqual(await readApproval(things, doc, READER), pending, 'for one approver only');
	const later = { ...doc, crystal: { name: 'Other' }, updatedAt: new Date(3000) };
	await keepApproval(things, doc, later, own);
	assert.deepEqual(approvals(things).map((row) => row.ownerId).sort(), [COMPONENT_OWNER, OWNER], 'the save writes the row of its owner only');
	assert.equal(approvals(things).find((row) => row.ownerId === OWNER)!.crystal.changedByOthers, false);
	assert.deepEqual(await readApproval(things, later, OWNER), pending);
	for (const time of [1000, 4000]) assert.deepEqual(await readApproval(things, { ...doc, updatedAt: new Date(time) }, OWNER), { approved: true, settled: false }, 'the approved content at another time');
});

test('the approval follows the owner and stays behind for others', async () => {
	const things = collection(), state = (doc: any) => readApproval(things, doc, OWNER);
	const one = page({ name: 'One' }), two = page({ name: 'Two' }), three = page({ name: 'Three' });
	await keepApproval(things, null, one, own);
	assert.deepEqual(await state(one), approved);
	await keepApproval(things, one, two, own);
	assert.deepEqual(await state(two), approved, 'a save without a version, while nobody else has written');
	await keepApproval(things, two, three, others);
	assert.deepEqual(await state(three), pending);
	const mine = page({ name: 'Three', notes: 'mine' });
	await keepApproval(things, three, mine, matched);
	assert.deepEqual(await state(mine), pending, 'a save on a pending change keeps it pending');
	await keepApproval(things, mine, two, own);
	assert.deepEqual(await state(two), { approved: true, settled: false }, 'approved content needs no second review');
	assert.equal(await approve(things, three), false, 'what was reviewed is not there now');
	assert.equal(await approve(things, two), true);
	assert.deepEqual(await state(two), approved);
	await keepApproval(things, two, one, matched);
	assert.deepEqual(await state(one), approved, 'a save that names its version moves the approval');
	assert.equal(approvals(things).length, 1);
});

test('a save without a version after somebody else wrote', async () => {
	const a = page({ name: 'A' }), b = page({ name: 'B' }), mine = page({ name: 'B', notes: 'mine' });
	for (const approves of [false, true]) {
		const things = collection();
		await keepApproval(things, null, a, own);
		await keepApproval(things, a, b, others); // the owner opens this one
		await keepApproval(things, b, a, others);
		if (approves) {
			things.rows.push(a);
			assert.equal(await approve(things, a), true); // in another tab
		}
		await keepApproval(things, a, mine, own);
		assert.deepEqual(await readApproval(things, mine, OWNER), pending, `approved between: ${approves}`);
	}
	const things = collection(...change(a, OWNER, { name: 'First' }, a.crystal));
	assert.deepEqual(await readApproval(things, a, OWNER), approved);
	await keepApproval(things, a, mine, own);
	assert.deepEqual(await readApproval(things, mine, OWNER), pending, 'after an incomplete history too');
});

test('an incomplete history ends at an approval of what the owner saw, and a change of others never ends', async () => {
	const a = page({ name: 'A' }), b = page({ name: 'B' }), c = page({ name: 'C' });
	const looked = async () => { const things = collection(...change(a, OWNER, { name: 'First' }, a.crystal)); assert.deepEqual(await readApproval(things, a, OWNER), approved); return things; };
	const causes = (things: any) => { const { everChangedByOthers, incomplete } = approvals(things)[0].crystal; return [everChangedByOthers, incomplete]; };
	const first = await looked();
	assert.deepEqual(causes(first), [false, true]);
	await keepApproval(first, a, b, own);
	assert.deepEqual(await readApproval(first, b, OWNER), pending, 'the first read does not end it');

	const seen = await looked();
	assert.equal(await approve(seen, a), true);
	assert.deepEqual(causes(seen), [false, 'seen']);
	await keepApproval(seen, a, b, own);
	assert.deepEqual(await readApproval(seen, b, OWNER), approved);
	await keepApproval(seen, b, c, { own: true, matched: true, restored: 'version' });
	assert.deepEqual(await readApproval(seen, c, OWNER), { approved: false, settled: false }, 'a version from the part that nobody knows');
	assert.deepEqual(causes(seen), [false, 'seen']);

	const both = await looked();
	await keepApproval(both, a, b, others);
	await readApproval(both, b, OWNER);
	assert.equal(await approve(both, b), true);
	assert.equal(causes(both)[0], true);
	await keepApproval(both, b, c, own);
	assert.deepEqual(await readApproval(both, c, OWNER), pending, 'both causes');

	// Rows from before there were two causes name one of them.
	for (const [ever, wanted] of [[true, pending], [false, approved]] as const) {
		const things = await looked(), row = approvals(things)[0].crystal;
		delete row.incomplete;
		row.everChangedByOthers = ever;
		assert.deepEqual(await readApproval(things, a, OWNER), approved);
		assert.equal(await approve(things, a), true);
		await keepApproval(things, a, b, own);
		assert.deepEqual(await readApproval(things, b, OWNER), wanted, `an older row: ${ever}`);
	}
});

test('the review shows every field that the hash covers', () => {
	const fields = { actionKey: 'other', version: 2, category: 'other', runtime: 'browser', appData: true, limits: { maxOps: 5 }, inputs: [{ name: 'a' }], capabilities: [{ capability: 'things.read' }], steps: [], anything: 'else' };
	for (const [field, value] of Object.entries(fields)) {
		const changed = action({ [field]: value });
		assert.notEqual(approvalHash(changed), approvalHash(action()), field);
		assert.deepEqual((approvalContent(changed) as Json)[field], value, field);
	}
	for (const field of ['name', 'description']) {
		const changed = action({ [field]: 'Other' });
		assert.equal(approvalHash(changed), approvalHash(action()), field);
		assert.equal(field in (approvalContent(changed) as Json), false, field);
	}
	assert.deepEqual(approvalContent(page()), page().crystal, 'all of any other document');
});

test('the mark of a limited token on an Action that it wrote', async () => {
	const token = { own: false, limited: 'token-a' }, one = action({ version: 1 }), two = action({ version: 2 }), three = action({ version: 3 }), four = action({ version: 4 });
	const writer = async (things: any, doc: any) => { const state = await readApproval(things, doc, OWNER); assert.equal(state.approved, false); return state.writer; };
	const made = collection();
	await keepApproval(made, null, one, token);
	assert.equal(await writer(made, one), 'token-a');
	await keepApproval(made, one, two, token);
	assert.equal(await writer(made, two), 'token-a', 'its own content before');
	await keepApproval(made, two, three, { own: false, limited: 'token-b' });
	assert.equal(await writer(made, three), undefined, 'the content before was of another token');
	await keepApproval(made, three, four, token);
	assert.equal(await writer(made, four), undefined, 'also when it writes again');
	assert.equal(await approve(made, four), true);
	await keepApproval(made, four, one, token);
	assert.equal(await writer(made, one), 'token-a', 'the owner approved the content before');
	await keepApproval(made, one, two, others);
	assert.equal(await writer(made, two), undefined, 'any other change ends it');
	for (const [from, save] of [[null, { ...token, restored: 'copy' as const }], [one, { ...token, restored: 'version' as const }]] as const) {
		const things = collection();
		if (from) await keepApproval(things, null, from, own);
		await keepApproval(things, from, two, save);
		assert.equal(await writer(things, two), undefined, `restored: ${save.restored}`);
	}
	const other = collection(), a = page({ name: 'A' });
	await keepApproval(other, null, a, token);
	assert.equal(await writer(other, a), undefined, 'Actions only');
});

test('one question for each change', async () => {
	const things = collection(), one = page({ name: 'One' }), two = page({ name: 'Two' }), three = page({ name: 'Three' });
	const ask = () => firstQuestion(things, 'page', OWNER);
	await keepApproval(things, null, one, own);
	await keepApproval(things, one, two, others);
	assert.deepEqual([await ask(), await ask()], [true, false]);
	await keepApproval(things, two, three, others);
	assert.equal(await ask(), false, 'the same question is still open');
	things.rows.push(three);
	assert.equal(await approve(things, three), true);
	await keepApproval(things, three, one, others);
	assert.deepEqual([await ask(), await ask()], [true, false]);
});

test('a save before the first read leaves the decision to the history', async () => {
	for (const [actor, wanted] of [[OWNER, approved], [EDITOR, pending]] as const) {
		const doc = page(), made = change(doc, OWNER, null, { name: 'First' }), then = change(doc, actor, { name: 'First' }, { name: 'Second' });
		const things = collection(...made, ...then);
		await keepApproval(things, page({ name: 'Second' }), doc, own);
		assert.equal(approvals(things).length, 1, 'the save writes a row');
		things.rows.push(...change(doc, OWNER, { name: 'Second' }, doc.crystal));
		assert.deepEqual(await readApproval(things, doc, OWNER), wanted);
		assert.equal(approvals(things).length, 1);
	}
	const doc = page(), things = collection(...change(doc, OWNER, null, doc.crystal));
	await keepApproval(things, page({ name: 'First' }), doc, others);
	assert.deepEqual(await readApproval(things, doc, OWNER), pending, 'a change by others is kept, with or without a history');
});

test('content that comes back', async () => {
	const a = page({ name: 'A' }), b = page({ name: 'B' }), c = page({ name: 'C' }), version = { own: true, matched: true, restored: 'version' as const };
	const alone = collection();
	await keepApproval(alone, null, a, own);
	await keepApproval(alone, a, b, own);
	await keepApproval(alone, b, a, version);
	assert.deepEqual(await readApproval(alone, a, OWNER), approved, 'nobody else ever wrote here');
	const shared = collection();
	await keepApproval(shared, null, a, own);
	await keepApproval(shared, a, b, others);
	await keepApproval(shared, b, a, version);
	assert.equal((await readApproval(shared, a, OWNER)).approved, true, 'the approved version');
	await keepApproval(shared, a, c, version);
	assert.deepEqual(await readApproval(shared, c, OWNER), pending, 'another version');
	const copy = collection();
	await keepApproval(copy, null, a, { own: true, restored: 'copy' });
	assert.deepEqual(await readApproval(copy, a, OWNER), pending, 'a copy that a restore made');
	const recovered = collection(...change(a, OWNER, null, a.crystal));
	await keepApproval(recovered, null, a, { own: true, restored: 'version' });
	assert.deepEqual(await readApproval(recovered, a, OWNER), approved, 'a deleted Thing with a history of its owner');
	const doc = page(), known = collection(...change(doc, OWNER, null, { name: 'First' }), ...change(doc, EDITOR, { name: 'First' }, doc.crystal));
	await keepApproval(known, null, doc, { own: true, restored: 'version' });
	assert.deepEqual(await readApproval(known, doc, OWNER), pending, 'a deleted Thing that somebody else changed');
});

test('a deleted Thing keeps the approval of its owner only', () => {
	const row = (ownerId: string, family: string) => ({ ownerId, crystal: { family } });
	const removed = (doc: Json) => (accessRowsOf({ shareId: 'page', ownerId: OWNER }) as any).$or.some((part: Json) => Object.entries(part).every(([path, wanted]: [string, any]) => {
		const held = path === 'ownerId' ? doc.ownerId : doc.crystal.family;
		return typeof wanted === 'string' ? held === wanted : wanted.$in ? wanted.$in.includes(held) : held !== wanted.$ne;
	}));
	assert.equal(removed(row(OWNER, 'approval')), false);
	assert.equal(removed(row(READER, 'approval')), true);
	for (const family of ['audience', 'run', 'run-scope']) assert.equal(removed(row(OWNER, family)), true, family);
	for (const family of ['consent', 'receipt']) assert.equal(removed(row(READER, family)), true, family);
	assert.equal(removed(row(READER, 'audience')), false);
});

test('other kinds, the same content and Thingtime itself write nothing', async () => {
	const things = collection();
	await keepApproval(things, null, page({ text: 'Hello' }, { thingtime: ['post'] }), others);
	await keepApproval(things, page(), page(), others);
	await keepApproval(things, action(), action({ description: 'Goes' }), others);
	await keepApproval(things, null, page(undefined, { ownerId: 'system' }), others);
	assert.equal(things.rows.length, 0);
	assert.deepEqual(things.reads, []);
	await keepApproval(things, page(undefined, { thingtime: ['data'] }), page(), others);
	assert.deepEqual(await readApproval(things, page(), OWNER), pending, 'a Thing that becomes a page');
});

test('the row of an approval is known by its owner and its kind, not by its id alone', async () => {
	const doc = page(), first = collection(...change(doc, OWNER, null, doc.crystal));
	assert.deepEqual(await readApproval(first, doc, OWNER), approved);
	const row = approvals(first)[0];
	for (const fields of [{ ownerId: EDITOR }, { thingtime: ['data'] }, { crystal: { ...row.crystal, family: 'audience' } }]) {
		const other = structuredClone({ ...row, ...fields }), things = collection(structuredClone(other), ...first.rows.filter((item) => item !== row));
		assert.deepEqual(await readApproval(things, doc, OWNER), pending, JSON.stringify(fields));
		await keepApproval(things, doc, page({ name: 'Later' }), own);
		assert.equal(await approve(things, doc), false);
		assert.deepEqual(things.rows.filter((item) => item.shareId === row.shareId), [other], 'it stays as it is');
	}
});

test('the history is read outside the transaction and confirmed inside it', async () => {
	const doc = page(), things = collection(...change(doc, OWNER, null, doc.crystal), doc);
	assert.deepEqual(await readIn(things, doc, OWNER, (work) => work('session')), approved);
	assert.deepEqual(things.reads.filter((read) => read.startsWith('many')), ['many', 'many'], 'the versions and their links');

	/** Something happens between the history and the transaction, the first `times` times. */
	const during = (times: number, happens: () => unknown) => async (work: (session: any) => Promise<any>) => { if (times-- > 0) await happens(); return work('session'); };
	const changed = page(), rows = collection(...change(changed, OWNER, null, changed.crystal), changed);
	assert.deepEqual(await readIn(rows, changed, OWNER, during(1, () => {
		const before = changed.crystal;
		changed.crystal = { name: 'Else' };
		rows.rows.push(...change(changed, EDITOR, before, changed.crystal));
	})), pending, 'a change of an editor');
	assert.equal(approvals(rows)[0].crystal.changedByOthers, true);

	const busy = page(), many = collection(...change(busy, OWNER, null, busy.crystal), busy);
	assert.deepEqual(await readIn(many, busy, OWNER, during(99, () => { busy.updatedAt = new Date(busy.updatedAt.getTime() + 1); })), pending, 'a document that never rests');
	assert.equal(approvals(many).length, 0, 'the next read asks again');
	assert.equal(await approve(many, busy, 'session'), true, 'its owner can always approve it');
	assert.deepEqual(await readApproval(many, busy, OWNER), approved);
});
