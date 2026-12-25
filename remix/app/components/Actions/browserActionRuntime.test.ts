import assert from 'node:assert/strict';
import test from 'node:test';
import { executeBrowserAction, type BrowserActionHost } from './browserActionRuntime';
import { sanitizeActionCrystal } from '~/schemas/registry';
import type { PreparedBrowserAction } from '~/schemas/browserActions';

const request = { op: 'http.request', method: 'GET', path: '/api/v1/things', feature: 'api.things', minimumVersion: '1.27.0', query: { q: '$input.query' } };
const program = (steps: Record<string, unknown>[] = [request, { op: 'return', value: '$step.1' }]): Record<string, any> => ({
	name: 'Read records', runtime: 'browser', inputs: [{ name: 'query', type: 'string' }],
	capabilities: [{ capability: 'http.request', endpoints: ['GET /api/v1/things'] }], steps
});
const prepared = (value = program()): PreparedBrowserAction => ({ ok: true, status: 'prepared', execution: 'browser', actionId: 'reader', viewer: { id: 'viewer-1' }, inputs: { query: 'my items & filter' }, program: value });
const host = (overrides: Partial<BrowserActionHost> = {}): BrowserActionHost => ({
	assertIdentity: (id) => assert.equal(id, 'viewer-1'), request: async () => ({ things: [{ title: 'Battery', serial: '0012' }] }),
	prepare: async () => { throw new Error('No child expected'); }, ...overrides
});

test('browser flow transports query values separately and transforms API data with the shared expression grammar', async () => {
	const result = await executeBrowserAction(prepared(program([
		request, { op: 'compute', value: { ttExpr: ['map', '$step.1.things', { title: '$item.title', serial: '$item.serial' }] } }, { op: 'return', value: '$step.2' }
	])), host({ request: async (step, actor, signal) => {
		assert.equal(step.path, '/api/v1/things'); assert.deepEqual(step.query, { q: 'my items & filter' });
		assert.equal(actor, 'viewer-1'); assert.ok(signal instanceof AbortSignal);
		return { things: [{ title: 'Battery', serial: '0012' }] };
	} }));
	assert.deepEqual(result, [{ title: 'Battery', serial: '0012' }]);
});

test('authoring refuses remote URLs, traversal, parameterized destinations and undeclared endpoints', () => {
	for (const path of ['https://example.com', '//example.com', '/api/v1/../auth', '/api/v1/things?q=1', '/api/v1/%74hings', '$input.query', '/api/v1/auth']) {
		assert.equal(sanitizeActionCrystal(program([{ ...request, path }])).ok, false, path);
	}
	assert.equal(sanitizeActionCrystal({ ...program(), runtime: 'server' }).ok, false);
	assert.equal(sanitizeActionCrystal(program([{ op: 'things.delete', id: '$input.query' }])).ok, false);
	assert.equal(sanitizeActionCrystal(program()).ok, true);
});

test('flow stops immediately when identity changes during a request', async () => {
	let changed = false, count = 0;
	await assert.rejects(executeBrowserAction(prepared(program([request, request])), host({
		assertIdentity: () => { if (changed) throw new Error('Account changed'); },
		request: async () => { count++; changed = true; return {}; }
	})), /Account changed/);
	assert.equal(count, 1);
});

test('child flows share recursion and operation budgets', async () => {
	const parent = program([{ op: 'actions.invoke', action: 'reader' }, { op: 'return', value: '$step.1' }]);
	parent.capabilities = [{ capability: 'actions.invoke', actions: ['reader'] }];
	await assert.rejects(executeBrowserAction(prepared(parent), host({ prepare: async () => prepared(parent) })), /Recursive/);
	const limited = program([request, request]); limited.limits = { maxOperations: 1 };
	let count = 0;
	await assert.rejects(executeBrowserAction(prepared(limited), host({ request: async () => { count++; return {}; } })), /budget/);
	assert.equal(count, 1);
});

test('failed requests do not trigger subsequent writes or automatic retries', async () => {
	let count = 0;
	await assert.rejects(executeBrowserAction(prepared(program([request, request])), host({ request: async () => { count++; throw new Error('Network failure'); } })), /Network failure/);
	assert.equal(count, 1);
});

test('conditional branches and false/zero results retain their values', async () => {
	const result = await executeBrowserAction(prepared(program([
		{ op: 'compute', value: 0 }, { ...request, when: false }, { op: 'return', value: { zero: '$step.1', skipped: '$step.2', flag: false } }
	])), host({ request: async () => assert.fail('Skipped branch must not request') }));
	assert.deepEqual(result, { zero: 0, skipped: null, flag: false });
});


test('a child deadline aborts a hanging host independently of its parent', async () => {
 const childProgram = { ...program(), limits: { timeoutMs: 10 } };
 const parent = program([{ op: 'actions.invoke', action: 'child' }]);
 parent.capabilities = [{ capability: 'actions.invoke', actions: ['child'] }];
 let childSignal: AbortSignal | undefined;
 // Keep Node alive while AbortSignal.timeout uses its unref'ed timer.
 const keepAlive = setTimeout(() => {}, 2000);
 try {
  await assert.rejects(executeBrowserAction(prepared(parent), host({
   prepare: async () => ({ ...prepared(childProgram), actionId: 'child' }),
   request: async (_step, _actor, signal) => { childSignal = signal; return new Promise(() => {}); }
  })), /timed out/);
  assert.equal(childSignal?.aborted, true);
 } finally { clearTimeout(keepAlive); }
});

test('each prepares every child under the pinned identity and resolves item/index inputs', async () => {
 const parent = program([{op:'each',action:'child',list:['a','b'],inputs:{query:'$item',position:'$index'},max:2}]);
 parent.capabilities = [{capability:'actions.invoke',actions:['child']}];
 const calls: unknown[] = [];
 const value = await executeBrowserAction(prepared(parent),host({prepare:async (action,inputs,actor)=>{
  calls.push([action,inputs,actor]);
  return {...prepared({...program([{op:'return',value:'$input.query'}])}),actionId:'child',inputs};
 }}));
 assert.deepEqual(value,['a','b']);
 assert.deepEqual(calls,[['child',{query:'a',position:0},'viewer-1'],['child',{query:'b',position:1},'viewer-1']]);
});

test('each refuses oversized batches before a child request, and never retries a failed child',async()=>{
 const parent=program([{op:'each',action:'child',list:[1,2],max:1}]); parent.capabilities=[{capability:'actions.invoke',actions:['child']}];
 let count=0;
 const gateway=host({prepare:async()=>{count++;throw new Error('Child failure');}});
 await assert.rejects(executeBrowserAction(prepared(parent),gateway),/item budget/); assert.equal(count,0);
 parent.steps[0].max=2;
 await assert.rejects(executeBrowserAction(prepared(parent),gateway),/Child failure/); assert.equal(count,1);
});

test('expression limits reject unsafe declarations and cannot be raised by children',async()=>{
 for(const expressionLimits of [{nodes:0},{nodes:1.5},{unknown:1}]) assert.equal(sanitizeActionCrystal({...program(),expressionLimits}).ok,false);
 const parent={...program([{op:'actions.invoke',action:'child'}]),expressionLimits:{nodes:5,listItems:2},capabilities:[{capability:'actions.invoke',actions:['child']}]};
 const child: Record<string,any>={...program([{op:'compute',value:{ttExpr:['map',[1,2,3],'$item']}}]),expressionLimits:{nodes:10000,listItems:5000}};
 await assert.rejects(executeBrowserAction(prepared(parent),host({prepare:async()=>({...prepared(child),actionId:'child'})})),/list|budget/i);
 child.steps=Array.from({length:6},()=>({op:'compute',value:{ttExpr:['add',1,2]}}));
 await assert.rejects(executeBrowserAction(prepared(parent),host({prepare:async()=>({...prepared(child),actionId:'child'})})),/budget/);
});

test('sibling Actions spend the same parent expression budget',async()=>{
 const parent={...program([{op:'actions.invoke',action:'child'},{op:'actions.invoke',action:'child'}]),expressionLimits:{nodes:3},capabilities:[{capability:'actions.invoke',actions:['child']}]};
 const child={...program([{op:'compute',value:{ttExpr:['add',1,2]}},{op:'compute',value:{ttExpr:['add',1,2]}}]),expressionLimits:{nodes:1000}};
 await assert.rejects(executeBrowserAction(prepared(parent),host({prepare:async()=>({...prepared(child),actionId:'child'})})),/budget/);
});


test('URI components survive saved JSON, validation and browser evaluation at ordinary nesting depth', async () => {
 const definition = program([{op:'return', value:{ttExpr:['concat','https://example.test/?q=',{ttExpr:['encodeURIComponent','$input.query']}]}}]);
 const saved = JSON.parse(JSON.stringify(definition));
 assert.equal(sanitizeActionCrystal(saved).ok, true);
 assert.equal(await executeBrowserAction(prepared(saved), host()), 'https://example.test/?q=my%20items%20%26%20filter');
 for (const expression of [['encodeURIComponent'], ['encodeURIComponent','a','b']]) assert.equal(sanitizeActionCrystal(program([{op:'return',value:{ttExpr:expression}}])).ok, false);
 let nested: any = {ttExpr:['encodeURIComponent','value']};
 for(let i=0;i<20;i++) nested = {ttExpr:['encodeURIComponent',nested]};
 assert.equal(sanitizeActionCrystal(program([{op:'return',value:nested}])).ok, true);
});

test('an Action cannot trust what an app wrote, also when the operation is computed', async () => {
	const bulk = (op: unknown) => {
		const value = program([{ op: 'http.request', method: 'POST', path: '/api/v1/things/bulk', feature: 'api.things-bulk', minimumVersion: '1.13.0', body: { op, ids: ['one'] } }]);
		return prepared({ ...value, capabilities: [{ capability: 'http.request', endpoints: ['POST /api/v1/things/bulk'] }] });
	};
	const sent: unknown[] = [], recording = host({ request: async (step) => { sent.push((step.body as any).op); return { ok: true }; } });
	for (const op of ['trust', '$input.query', { ttConcat: ['tr', 'ust'] }]) await assert.rejects(executeBrowserAction({ ...bulk(op), inputs: { query: 'trust' } }, recording), /cannot trust/);
	assert.deepEqual(sent, []);
	await executeBrowserAction(bulk('move'), recording);
	assert.deepEqual(sent, ['move'], 'other operations are unchanged');
});

test('an Action reads what waits for approval and never approves it', async () => {
	const send = (method: string, path: string, feature: string) => prepared({ ...program([{ op: 'http.request', method, path, feature, minimumVersion: '1.0.0', ...(method === 'GET' ? {} : { body: { documents: [] } }) }]), capabilities: [{ capability: 'http.request', endpoints: [`${method} ${path}`] }] });
	const sent: string[] = [], recording = host({ request: async (step) => { sent.push(`${step.method} ${step.path}`); return { ok: true }; } });
	for (const [path, feature] of [['/api/v1/things/review', 'api.things-review'], ['/api/v1/actions/run-scope', 'api.actions-run-scope']]) {
		await assert.rejects(executeBrowserAction(send('POST', path, feature), recording), /cannot approve something for a person/);
		await executeBrowserAction(send('GET', path, feature), recording);
	}
	assert.deepEqual(sent, ['GET /api/v1/things/review', 'GET /api/v1/actions/run-scope']);
});

// onError: "continue" (api.actions-run 1.57.0)
const refusal = (status: number, message = 'The saved place is a different place', reason?: string) => Object.assign(new Error(message), { status, ...(reason ? { reason } : {}) });
const batch = (onError?: string, childRequest: Record<string, unknown> = { ...request, query: { q: '$input.query' } }) => {
	const child = program([childRequest, { op: 'return', value: '$step.1' }]);
	const parent = program([
		{ op: 'each', list: ['a', 'b', 'c'], action: 'child', inputs: { query: '$item' }, ...(onError ? { onError } : {}) },
		{ op: 'return', value: { results: '$step.1', failed: { ttExpr: ['filter', '$step.1', { ttExpr: ['eq', '$item.failed', true] }] } } }
	]);
	parent.capabilities = [{ capability: 'actions.invoke', actions: ['child'] }];
	const sent: unknown[] = [];
	const run = (overrides: Partial<BrowserActionHost> = {}) => executeBrowserAction(prepared(parent), host({
		prepare: async (_action, inputs) => ({ ...prepared(child), actionId: 'child', inputs }),
		request: async (step) => { sent.push(step.query.q); if (step.query.q === 'b') throw refusal(409, undefined, 'place-changed'); return { found: step.query.q }; },
		...overrides
	}));
	return { run, sent };
};

test('a batch of three records the one refused request and finishes the other two', async () => {
	const { run, sent } = batch('continue');
	const trace: any[] = [];
	const result: any = await run({ recordStep: (entry) => trace.push(entry) });
	assert.deepEqual(sent, ['a', 'b', 'c']);
	assert.deepEqual(result.results, [{ found: 'a' }, { failed: true, status: 409, error: 'The saved place is a different place', reason: 'place-changed' }, { found: 'c' }]);
	assert.equal(result.failed.length, 1);
	assert.equal(trace.find((entry) => entry.op === 'each').status, 'error');
});

test('without onError a refused request ends the run where it did before, also inside each', async () => {
	const { run, sent } = batch();
	await assert.rejects(run(), (error: any) => error.status === 409 && /different place/.test(error.message));
	assert.deepEqual(sent, ['a', 'b']);
});

test('a request step records its own refusal, sends nothing again and keeps a 401 or 403 a refusal', async () => {
	for (const status of [401, 403, 409]) {
		let count = 0;
		const result = await executeBrowserAction(prepared(program([
			{ ...request, onError: 'continue' },
			{ op: 'return', value: { failed: '$step.1.failed', status: '$step.1.status', error: '$step.1.error', things: '$step.1.things' } }
		])), host({ request: async () => { count++; throw Object.assign(refusal(status, 'Refused'), { review: { secret: 'never copied' } }); } }));
		assert.deepEqual(result, { failed: true, status, error: 'Refused' });
		assert.equal(count, 1);
	}
});

test('a child that fails is recorded with its own message, and a request without an answer has status null', async () => {
	const parent = program([{ op: 'actions.invoke', action: 'child', onError: 'continue' }, { op: 'return', value: '$step.1' }]);
	parent.capabilities = [{ capability: 'actions.invoke', actions: ['child'] }];
	const failing = program([{ op: 'fail', message: 'Choose an address' }]);
	assert.deepEqual(await executeBrowserAction(prepared(parent), host({ prepare: async () => ({ ...prepared(failing), actionId: 'child' }) })), { failed: true, status: null, error: 'Choose an address' });
	assert.deepEqual(await executeBrowserAction(prepared(parent), host({ prepare: async () => { throw refusal(404, 'Action not found'); } })), { failed: true, status: 404, error: 'Action not found' });
	assert.deepEqual(await executeBrowserAction(prepared(program([{ ...request, onError: 'continue' }])), host({ request: async () => { throw new TypeError('Failed to fetch'); } })), { failed: true, status: null, error: 'Failed to fetch' });
});

test('onError never carries a run past a changed account, a spent budget, a timeout or its own program fault', async () => {
	let changed = false;
	const identity = batch('continue');
	await assert.rejects(identity.run({
		assertIdentity: () => { if (changed) throw new Error('Account changed'); },
		request: async (step) => { identity.sent.push(step.query.q); changed = true; throw refusal(401, 'Sign in'); }
	}), /Account changed/);
	assert.deepEqual(identity.sent, ['a']);

	const limited = program([{ ...request, onError: 'continue' }, { ...request, onError: 'continue' }]); limited.limits = { maxOperations: 1 };
	await assert.rejects(executeBrowserAction(prepared(limited), host()), /operation budget/);

	const slow = program([{ ...request, onError: 'continue' }, { op: 'return', value: 'finished' }]); slow.limits = { timeoutMs: 10 };
	const keepAlive = setTimeout(() => {}, 2000);
	try { await assert.rejects(executeBrowserAction(prepared(slow), host({ request: () => new Promise(() => {}) })), /timed out/); }
	finally { clearTimeout(keepAlive); }

	// A fault in the step's own values is the program's, not a refusal.
	const faulty = program([{ ...request, query: { q: { ttExpr: ['div', 1, 0] } }, onError: 'continue' }]);
	await assert.rejects(executeBrowserAction(prepared(faulty), host({ request: async () => assert.fail('must not send') })), /div by zero/);
});

test('saving keeps onError only where it means something, and leaves an older Action as it was', () => {
	const invoke = { capability: 'actions.invoke', actions: ['child'] };
	const kept = program([{ ...request, onError: 'continue' }, { op: 'actions.invoke', action: 'child', onError: 'continue' }, { op: 'each', list: [], action: 'child', onError: 'continue' }]);
	kept.capabilities.push(invoke);
	const saved = sanitizeActionCrystal(kept);
	assert.equal(saved.ok, true);
	assert.deepEqual((saved as any).crystal.steps.map((step: any) => step.onError), ['continue', 'continue', 'continue']);
	for (const step of [{ ...request, onError: 'retry' }, { ...request, onError: true }, { op: 'compute', value: 1, onError: 'continue' }, { op: 'fail', message: 'No', onError: 'continue' }, { op: 'return', value: 1, onError: 'continue' }])
		assert.match((sanitizeActionCrystal(program([step])) as any).error, /onError must be "continue"/);
	const older = sanitizeActionCrystal(program([{ ...request, onError: null }, { op: 'return', value: '$step.1' }]));
	assert.deepEqual((older as any).crystal.steps, (sanitizeActionCrystal(program()) as any).crystal.steps);
	assert.equal(JSON.stringify((older as any).crystal).includes('onError'), false);
});
