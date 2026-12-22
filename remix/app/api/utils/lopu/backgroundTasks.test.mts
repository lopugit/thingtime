import assert from 'node:assert/strict';
import { mock, test, beforeEach } from 'node:test';
const readProjections: any[] = [];
const rows: any[] = [],
	pending: Promise<unknown>[] = [];
let beforeUpdate: ((update:any)=>Promise<void>) | null = null;
let chatAccessible = true;
let savedProviderId: string | null = null;
let admissionMode: 'okay' | 'throw' | 'claimed-throw' = 'okay';
let user: any = { id: 'owner', accountKind: 'user', temporary: false };
const match = (row: any, filter: any) =>
	Object.entries(filter).every(([key, value]: any) => {
		if (key === '$or') return value.some((part: any) => match(row, part));
		const actual = key.split('.').reduce((r: any, part: string) => r?.[part], row);
		if (value && typeof value === 'object' && '$exists' in value) return (actual !== undefined) === value.$exists;
		if (value && typeof value === 'object' && '$ne' in value) return actual !== value.$ne;
		if (value && typeof value === 'object' && '$lt' in value) return actual < value.$lt;
    if (value && typeof value === 'object' && '$gt' in value) return actual > value.$gt;
		return Array.isArray(actual) ? actual.includes(value) : actual === value;
	});
const patch = (row: any, update: any) => {
	for (const [key, value] of Object.entries(update.$set || {})) {
		const parts = key.split('.');
		if (parts.length === 1) row[key] = value;
		else row[parts[0]][parts[1]] = value;
	}
	for (const key of Object.keys(update.$unset || {})) delete row[key];
};
const collection: any = {
	findOne: async (filter: any, options?: any) => { readProjections.push(options?.projection); return rows.find((row) => match(row, filter)) || null; },
	find: (filter: any) => ({ sort: () => ({ limit: () => ({ toArray: async () => rows.filter((row) => match(row, filter)) }) }) }),
	insertOne: async (row: any) => {
		if (
			rows.some(
				(old) =>
					old.shareId === row.shareId ||
					(row.uniqueKeys && old.uniqueKeys && Buffer.from(old.uniqueKeys[0].value()).equals(Buffer.from(row.uniqueKeys[0].value())))
			)
		)
			throw Object.assign(new Error('duplicate'), { code: 11000 });
		rows.push(row);
	},
	updateOne: async (filter: any, update: any) => {
  await beforeUpdate?.(update);
		const row = rows.find((row) => match(row, filter));
		if (row) patch(row, update);
		return { matchedCount: row ? 1 : 0 };
	},
	updateMany: async (filter: any, update: any) => {
		rows.filter((row) => match(row, filter)).forEach((row) => patch(row, update));
	}
};
mock.module('@vercel/functions', { namedExports: { waitUntil: (promise: Promise<unknown>) => pending.push(promise) } });
mock.module('../mongodb/collections', { namedExports: { getHomeThingsCollection: async () => collection } });
mock.module('../mongodb/endpoint', {
	namedExports: { getRequestMongoEndpoint: async (request: Request) => request.headers.get('x-test-endpoint') || null }
});
mock.module('../auth/getCurrentUser', { namedExports: { getCurrentUser: async () => user } });
mock.module('../messenger/lopuChats', {
	namedExports: { persistLopuUserTurn: async (_owner: string, input: any) => chatAccessible ? { ok: true, messages: [input] } : { ok: false, status: 404, error: 'Not found' }, getLopuChat: async () => (chatAccessible ? { ok: true, settings: { providerId: savedProviderId } } : { ok: false, status: 404, error: 'Not found' }) }
});
mock.module('../rateLimit/enforce', {
	namedExports: { enforceRateLimit: async () => ({ allowed: true }), rateLimitedResponseInit: () => ({ status: 429 }) }
});
mock.module('./continuationAdmission.server', {namedExports: {admitLopuWorkflow: async (_request: Request, row: any) => {
 row.workflowInput={privateGrant:true};
 if (admissionMode === 'claimed-throw') row.workerStarted=true;
 if (admissionMode !== 'okay') throw new Error('Admission write failed');
 return {ok:true};
}}});
const { startBackgroundTask, executeBackgroundTask, readBackgroundTasks, stopBackgroundTask, readCheckpointToolResults } = await import('./backgroundTasks');
beforeEach(() => {
	chatAccessible = true; savedProviderId = null; admissionMode='okay'; beforeUpdate=null;
	rows.length = 0;
	pending.length = 0;
	user = { id: 'owner', accountKind: 'user', temporary: false };
});
const request = (id = 'once', body: any = { text: 'hello', requestId: id }, signal?: AbortSignal) =>
	new Request('https://example.test/api/v1/lopu/chats/reply', {
		method: 'POST',
		signal,
		headers: { 'Content-Type': 'application/json', 'X-Thingtime-Background-Id': id, 'X-Thingtime-Task-Owner': 'owner' },
		body: JSON.stringify(body)
	});
const read = (id: string, offset = 0, origin = 'https://example.test') =>
	readBackgroundTasks(new Request(`${origin}/api/v1/lopu/tasks?id=${id}&offset=${offset}`));
test('accepted inference survives caller cancellation and identical concurrent admission executes once', async () => {
	let calls = 0;
	let release: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	const execute = async (req: Request) => {
		calls++;
		await gate;
		assert.equal(req.signal.aborted, false);
		return new Response('{"type":"meta","chatId":"chat"}\n{"type":"delta","text":"Saved"}\n{"type":"done"}\n', {
			headers: { 'Content-Type': 'application/x-ndjson' }
		});
	};
	const abort = new AbortController();
	try {
		const [a, b] = await Promise.all([startBackgroundTask(request('once', undefined, abort.signal), execute), startBackgroundTask(request(), execute)]);
		assert.equal(a.status, 202);
		assert.equal(b.status, 202);
		abort.abort();
	} finally {
		release!();
		await Promise.all(pending);
	}
	assert.equal(calls, 1);
	assert.equal(rows.length, 1);
	const detail = await (await read(rows[0].shareId)).json();
	assert.equal(detail.task.status, 'completed');
	assert.equal(detail.task.chatId, 'chat');
	assert.match(detail.output, /Saved/);
	const overview = await (await readBackgroundTasks(new Request('https://example.test/api/v1/lopu/tasks'))).json();
	assert.equal('secure' in overview.tasks[0], false);
	assert.equal('output' in overview.tasks[0], false);
});
test('owner, origin, data source and immutable payload fence replay and output', async () => {
	const execute = async () => new Response('ok');
	await startBackgroundTask(request(), execute);
	await Promise.all(pending);
	assert.equal((await startBackgroundTask(request('once', { text: 'different' }), execute)).status, 409);
	const id = rows[0].shareId;
	user = { id: 'other', accountKind: 'user' };
	assert.equal((await read(id)).status, 404);
	assert.equal((await startBackgroundTask(request(), execute)).status, 401);
	user = { id: 'owner', accountKind: 'user' };
	assert.equal((await read(id, 0, 'https://other.test')).status, 404);
	assert.equal(
		(await readBackgroundTasks(new Request(`https://example.test/api/v1/lopu/tasks?id=${id}`, { headers: { 'x-test-endpoint': 'other-db' } })))
			.status,
		404
	);
});
test('a done frame does not turn an interrupted or token-limited reply into success', async () => {
	await startBackgroundTask(
		request(),
		async () =>
			new Response('{"type":"delta","text":"partial"}\n{"type":"done","stopReason":"max_tokens"}\n', {
				headers: { 'Content-Type': 'application/x-ndjson' }
			})
	);
	await Promise.all(pending);
	const result = await (await read(rows[0].shareId)).json();
	assert.equal(result.task.status, 'needs-attention');
	assert.match(result.output, /partial/);
});
test('an early accepted line binds the chat and stays readable while the model is quiet', async () => {
	let stream!: ReadableStreamDefaultController<Uint8Array>;
	const encoder = new TextEncoder();
	await startBackgroundTask(request('quiet'), async () => new Response(new ReadableStream({
		start(controller) {
			stream = controller;
			controller.enqueue(encoder.encode('{"type":"accepted","chatId":"early-chat","userMessageId":"u","requestId":"quiet"}\n'));
		}
	}), { headers: { 'Content-Type': 'application/x-ndjson' } }));
	await new Promise(resolve => setTimeout(resolve, 50));
	// a second line inside the read loop's one-second save window
	stream.enqueue(encoder.encode('{"type":"thinking","text":"Weighing options"}\n'));
	// no further chunks arrive (a long think): the heartbeat flushes it
	await new Promise(resolve => setTimeout(resolve, 1700));
	const running = await (await read(rows[0].shareId)).json();
	// finish the stream before asserting so a failure cannot leave it open
	stream.enqueue(encoder.encode('{"type":"delta","text":"Done"}\n{"type":"done","stopReason":"end_turn"}\n'));
	stream.close();
	await Promise.all(pending);
	assert.equal(running.task.status, 'running');
	assert.equal(running.task.chatId, 'early-chat');
	assert.match(running.output, /Weighing options/);
	const finished = await (await read(rows[0].shareId)).json();
	assert.equal(finished.task.status, 'completed');
	assert.equal(finished.task.chatId, 'early-chat');
});
test('server stop reaches only its accepted task, and stale execution never restarts', async () => {
	let calls = 0;
	const accepted = await startBackgroundTask(request(), async (req) => {
		calls++;
		await new Promise<void>((resolve) => req.signal.addEventListener('abort', () => resolve(), { once: true }));
		return new Response('{"type":"done","stopReason":"aborted"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } });
	});
	const { task } = await accepted.json();
	const stop = await stopBackgroundTask(
		new Request('https://example.test/api/v1/lopu/tasks', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id: task.id, action: 'stop' })
		})
	);
	assert.equal(stop.status, 200);
	await Promise.all(pending);
	assert.equal(rows[0].crystal.status, 'stopped');
	rows[0].crystal.status = 'running';
	rows[0].deadlineAt = new Date(0);
	const detail = await (await read(task.id)).json();
	assert.equal(detail.task.status, 'needs-attention');
	assert.equal(calls, 1);
});

test('browser-facing origin survives the local reverse proxy and rejects a foreign origin', async () => {
	const headers = {
		'Content-Type': 'application/json',
		'X-Thingtime-Background-Id': 'proxy',
		Origin: 'https://public.test',
		'x-forwarded-host': 'public.test',
		'x-forwarded-proto': 'https'
	};
	const req = new Request('http://127.0.0.1:10000/api/v1/lopu/chats/reply', { method: 'POST', headers, body: JSON.stringify({ text: 'proxy' }) });
	assert.equal((await startBackgroundTask(req, async () => new Response('ok'))).status, 202);
	await Promise.all(pending);
	const bad = new Request(req.url, { method: 'POST', headers: { ...headers, Origin: 'https://foreign.test' }, body: '{}' });
	assert.equal((await startBackgroundTask(bad, async () => new Response('wrong'))).status, 401);
});
test('EOF without done stays interrupted and output expires without releasing its operation id', async () => {
	let calls = 0;
	const execute = async () => {
		calls++;
		return new Response('{"type":"delta","text":"kept"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } });
	};
	await startBackgroundTask(request(), execute);
	await Promise.all(pending);
	assert.equal((await (await read(rows[0].shareId)).json()).task.status, 'needs-attention');
	rows[0].outputExpiresAt = new Date(0);
	assert.equal((await read(rows[0].shareId)).status, 410);
	assert.equal(rows[0].secure.value().length, 0);
	assert.equal((await startBackgroundTask(request(), execute)).status, 202);
	assert.equal(calls, 1);
});

test('Stop before admission leaves a tombstone that prevents late execution', async () => {
	const stopped = await stopBackgroundTask(
		new Request('https://example.test/api/v1/lopu/tasks', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ requestId: 'late', action: 'stop' })
		})
	);
	assert.equal(stopped.status, 200);
	let calls = 0;
	assert.equal(
		(
			await startBackgroundTask(request('late'), async () => {
				calls++;
				return new Response('wrong');
			})
		).status,
		409
	);
	assert.equal(calls, 0);
});

test('bounded output preserves a Unicode pair and rechecks conversation access', async () => {
	const output = 'a'.repeat(65535) + '🦄' + 'tail';
	await startBackgroundTask(request('unicode', { chatId: 'owned-chat', text: 'hello' }), async () => new Response(output));
	await Promise.all(pending);
	const id = rows[0].shareId;
	const first = await (await read(id)).json();
	const next = await (await read(id, first.offset)).json();
	assert.equal(first.output + next.output, output);
	assert.equal(first.offset, 65535);
	chatAccessible = false;
	assert.equal((await read(id)).status, 404);
});
test('two operation ids cannot concurrently execute against one existing chat', async () => {
	let release: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	let calls = 0;
	const execute = async () => {
		calls++;
		await gate;
		return new Response('done');
	};
	try {
		const results = await Promise.all(
			['first', 'second'].map((id) => startBackgroundTask(request(id, { chatId: 'owned-chat', text: 'hello', requestId: id }), execute))
		);
		assert.deepEqual(results.map((r) => r.status).sort(), [202, 409]);
	} finally {
		release!();
		await Promise.all(pending);
	}
	// Admission can return before the worker acquires its gateway lease. Count
	// executions after draining the admitted work, rather than racing its start.
	assert.equal(calls, 1);
});


test('a healthy worker renews its lease beyond the old task deadline without aborting', async () => {
 mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: new Date('2026-09-17T00:00:00Z') });
 let release!: () => void;
 let workerSignal!: AbortSignal;
 const gate = new Promise<void>(resolve => { release = resolve; });
 try {
  await startBackgroundTask(request('long-work'), async req => {
   workerSignal = req.signal;
   await gate;
   return new Response('{"type":"done","stopReason":"end_turn"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } });
  });
  for (let i = 0; i < 20; i++) {
   mock.timers.tick(20_000);
   await new Promise(resolve => setImmediate(resolve));
   assert.ok(rows[0].deadlineAt.getTime() > Date.now());
   assert.equal(workerSignal.aborted, false);
  }
  release(); await Promise.all(pending);
  assert.equal(rows[0].crystal.status, 'completed');
 } finally { release?.(); await Promise.all(pending); mock.timers.reset(); }
});

test('notes are persisted without cancelling an active task and recheck scope/membership', async () => {
 let release!: () => void;
 const gate = new Promise<void>(resolve => { release = resolve; });
 const accepted = await startBackgroundTask(request('note-target', { chatId: 'chat', text: 'work', requestId: 'note-target' }), async () => { await gate; return new Response('done'); });
 const { task } = await accepted.json();
 const note = (origin = 'https://example.test', text = 'Extra detail') => new Request(`${origin}/api/v1/lopu/tasks`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Thingtime-Task-Owner': 'owner' }, body: JSON.stringify({ action: 'note', id: task.id, noteId: 'note-1', text }) });
 try {
 const first = await stopBackgroundTask(note());
 assert.equal(first.status, 200);
 const payload = await first.json();
 assert.equal(payload.active, true);
 assert.equal(payload.messages[0].text, 'Extra detail');
 const replay = await (await stopBackgroundTask(note())).json();
 assert.equal(replay.messages[0].requestId, payload.messages[0].requestId);
 assert.notEqual(rows[0].cancelRequested, true);
 assert.equal((await stopBackgroundTask(note('https://other.test'))).status, 404);
 chatAccessible = false;
 assert.equal((await stopBackgroundTask(note())).status, 404);
 assert.equal((await stopBackgroundTask(note('https://example.test', 'x'.repeat(8001)))).status, 400);
 } finally { release(); await Promise.all(pending); }
});

test('durable child claims execution before its handler begins and Stop cancels the root', async () => {
 rows.push({shareId:'root',ownerId:'owner',thingtime:['lopu-background-task'],taskScope:'scope',crystal:{status:'needs-attention',workflowStatus:'running'}});
 let calls=0;
 const response=await startBackgroundTask(request('child',{chatId:'chat',requestId:'child',text:'Continue',management:'server'}), async () => {
  calls++; assert.equal(rows.find(row=>row.crystal.requestId==='child').workerStarted,true);
  return new Response('{"type":"done","stopReason":"checkpoint"}\n',{headers:{'Content-Type':'application/x-ndjson'}});
 }, {user,scope:'scope',rootTaskId:'root',wait:true});
 assert.equal(response.status,202); assert.equal(calls,1);
 const child=rows.find(row=>row.crystal.requestId==='child');
 // Stop's authenticated request scope must match the stored scope.
 const {backgroundTaskScopeFor}=await import('./backgroundTaskScope');
 const stopRequest=new Request('https://example.test/api/v1/lopu/tasks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'stop',id:child.shareId})});
 const scope=await backgroundTaskScopeFor(stopRequest); rows[0].taskScope=scope; child.taskScope=scope;
 assert.equal((await stopBackgroundTask(stopRequest)).status,200); assert.equal(rows[0].cancelRequested,true); assert.equal(child.cancelRequested,true);
});

const pendingServerRoot = async (id = 'server') => {
 const response = await startBackgroundTask(request(id, {chatId:'chat',requestId:id,text:'hello',management:'server'}), async()=>{throw new Error('Must never execute in admission');});
 return {response,row:rows.find(row=>row.crystal.requestId===id)};
};
test('admission exceptions retire unclaimed roots and release the conversation safely', async () => {
 admissionMode='throw'; const {response,row}=await pendingServerRoot();
 assert.equal(response.status,409); assert.equal(row.cancelRequested,true);
 assert.equal(row.crystal.workflowStatus,'needs-attention'); assert.equal(row.uniqueKeys,undefined); assert.equal(row.workflowInput,undefined);
 admissionMode='okay'; assert.equal((await pendingServerRoot('fresh')).response.status,202);
});
test('ambiguous scheduler failure retains a claimed worker lock until it stops', async () => {
 admissionMode='claimed-throw'; const {response,row}=await pendingServerRoot();
 assert.equal(response.status,409); assert.equal(row.cancelRequested,true); assert.equal(row.crystal.workflowStatus,'running');
 assert.ok(row.uniqueKeys); assert.ok(row.workflowInput);
 admissionMode='okay'; assert.equal((await pendingServerRoot('fresh')).response.status,409);
});
test('expired unstarted admissions clear their grant and lock without executing work', async () => {
 const {row}=await pendingServerRoot(); row.deadlineAt=new Date(0);
 const response=await read(row.shareId); assert.equal(response.status,200);
 assert.equal(row.crystal.status,'needs-attention'); assert.equal(row.crystal.workflowStatus,'needs-attention'); assert.equal(row.cancelRequested,true);
 assert.equal(row.uniqueKeys,undefined); assert.equal(row.workflowInput,undefined);
 assert.equal((await pendingServerRoot('fresh')).response.status,202);
});
test('Stop before scheduler dispatch finalizes the unclaimed root immediately', async () => {
 const {row}=await pendingServerRoot();
 const response=await stopBackgroundTask(new Request('https://example.test/api/v1/lopu/tasks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'stop',id:row.shareId})}));
 assert.equal(response.status,200); assert.equal(row.crystal.status,'stopped'); assert.equal(row.crystal.workflowStatus,'stopped'); assert.equal(row.cancelRequested,true);
 assert.equal(row.uniqueKeys,undefined); assert.equal(row.workflowInput,undefined);
 assert.equal((await pendingServerRoot('fresh')).response.status,202);
});
test('an expired worker lease alone never retires a claimed durable root', async () => {
 const {row}=await pendingServerRoot(); row.workerStarted=true; row.deadlineAt=new Date(0);
 await read(row.shareId); assert.equal(row.crystal.status,'running'); assert.equal(row.cancelRequested,undefined); assert.ok(row.uniqueKeys);
});

for (const child of [false, true]) test(`Stop/redelivery retains ${child ? 'child' : 'root'} execution claim and late receipts until acknowledgment`, async () => {
 const {row:root} = await pendingServerRoot();
 root.workerStarted = true;
 if (child) {root.workerFinishedAt = new Date();root.crystal.status = 'needs-attention';}
 const row = child ? {...root,shareId:'held-child',rootTaskId:root.shareId,crystal:{...root.crystal,requestId:'child',status:'running',workflowStatus:undefined},workerFinishedAt:undefined,uniqueKeys:undefined} : root;
 if (child) rows.push(row);
 root.activeWorkerRequestId = row.crystal.requestId;
 let stream!: ReadableStreamDefaultController<Uint8Array>;
 const encoder = new TextEncoder();
 const execute = executeBackgroundTask(request(row.crystal.requestId), async () => new Response(new ReadableStream({start(controller){stream=controller;}}),{headers:{'Content-Type':'application/x-ndjson'}}), row, user);
 const flush = () => new Promise(resolve => setImmediate(resolve));
 await flush();
 stream.enqueue(encoder.encode('{"type":"tool_result","summary":"before stop"}\n')); await flush();
 const stop = new Request('https://example.test/api/v1/lopu/tasks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'stop',id:root.shareId})});
 assert.equal((await stopBackgroundTask(stop)).status,200);
 const {finalizeLopuWorkflow} = await import('./continuationFinalization.server');
 assert.equal(await finalizeLopuWorkflow(root.shareId,'stopped'),false);
 assert.ok(root.uniqueKeys);
 assert.equal(row.crystal.status,'running');
 assert.equal((await pendingServerRoot('overlap')).response.status,409,'another send cannot overlap uncertain execution');
 stream.enqueue(encoder.encode('{"type":"tool_result","summary":"late saved receipt"}\n{"type":"done","stopReason":"aborted"}\n'));
 stream.close(); await execute;
 assert.ok(row.workerFinishedAt);
 assert.match(Buffer.from(row.secure.value()).toString('utf8'),/late saved receipt/);
 assert.equal(root.crystal.workflowStatus,'stopped');
 assert.equal(root.uniqueKeys,undefined);
 assert.equal(root.activeWorkerRequestId,undefined);
 assert.equal((await pendingServerRoot('after-ack')).response.status,202);
});

test('output limit aborts but never acknowledges before the response producer closes', async () => {
 const {row} = await pendingServerRoot(); row.workerStarted=true; row.activeWorkerRequestId=row.crystal.requestId;
 let stream!: ReadableStreamDefaultController<Uint8Array>;
 const run = executeBackgroundTask(request(row.crystal.requestId),async()=>new Response(new ReadableStream({start(controller){stream=controller;}}),{headers:{'Content-Type':'application/x-ndjson'}}),row,user);
 const flush = () => new Promise(resolve => setImmediate(resolve)); await flush();
 stream.enqueue(new Uint8Array(2 * 1024 * 1024 + 1)); await flush();
 const {finalizeLopuWorkflow} = await import('./continuationFinalization.server');
 assert.equal(await finalizeLopuWorkflow(row.shareId,'needs-attention'),false);
 assert.ok(row.uniqueKeys); assert.equal(row.workerFinishedAt,undefined);
 stream.close(); await run;
 assert.ok(row.workerFinishedAt); assert.equal(row.uniqueKeys,undefined);
});
test('an errored response without a verified producer close remains fenced', async () => {
 const {row} = await pendingServerRoot(); row.workerStarted=true; row.activeWorkerRequestId=row.crystal.requestId;
 await executeBackgroundTask(request(row.crystal.requestId),async()=>new Response(new ReadableStream({start(controller){controller.error(new Error('uncertain producer'));}})),row,user);
 const {finalizeLopuWorkflow} = await import('./continuationFinalization.server');
 assert.equal(await finalizeLopuWorkflow(row.shareId,'needs-attention'),false);
 assert.equal(row.workerFinishedAt,undefined); assert.ok(row.uniqueKeys);
 assert.equal((await pendingServerRoot('blocked')).response.status,409);
});

test('a delayed pending finalizer cannot overwrite acknowledged completion or change its outcome', async () => {
 const {row}=await pendingServerRoot(); row.workerStarted=true; row.activeWorkerRequestId=row.crystal.requestId;
 let stream!:ReadableStreamDefaultController<Uint8Array>;
 const execution=executeBackgroundTask(request(row.crystal.requestId),async()=>new Response(new ReadableStream({start(controller){stream=controller;}})),row,user);
 await new Promise(resolve=>setImmediate(resolve));
 let release!:()=>void; let reached!:()=>void;
 const ready=new Promise<void>(resolve=>{reached=resolve;});
 beforeUpdate=async(update:any)=>{if(update.$set?.['crystal.stage']==='Waiting for worker to stop'){beforeUpdate=null; reached();await new Promise<void>(resolve=>{release=resolve;});}};
 const {finalizeLopuWorkflow}=await import('./continuationFinalization.server');
 const pending=finalizeLopuWorkflow(row.shareId,'stopped'); await ready;
 stream.close(); await execution;
 assert.ok(row.workflowFinalizedAt); assert.equal(row.crystal.workflowStatus,'stopped');
 release(); await pending;
 await finalizeLopuWorkflow(row.shareId,'completed');
 assert.equal(row.crystal.workflowStatus,'stopped');
 assert.equal(row.crystal.stage,'Stopped'); assert.equal(row.uniqueKeys,undefined);
});

test('Stop in the reserved-before-child-insert gap prevents the delayed handler from running', async () => {
 const {row:root}=await pendingServerRoot(); root.workerStarted=true; root.workerFinishedAt=new Date(); root.crystal.status='needs-attention'; root.activeWorkerRequestId='delayed-child';
 const {finalizeLopuWorkflow}=await import('./continuationFinalization.server');
 assert.equal(await finalizeLopuWorkflow(root.shareId,'stopped'),true);
 assert.equal(root.uniqueKeys,undefined);
 let calls=0;
 const response=await startBackgroundTask(request('delayed-child',{chatId:'chat',requestId:'delayed-child',text:'Continue',management:'server'}),async()=>{calls++;return new Response('Must not execute');},{user,scope:root.taskScope,rootTaskId:root.shareId,wait:true});
 assert.equal(response.status,202); assert.equal(calls,0);
 const child=rows.find(row=>row.crystal.requestId==='delayed-child');
 assert.equal(child.crystal.status,'stopped'); assert.ok(child.workerFinishedAt);
 assert.equal(root.crystal.workflowStatus,'stopped'); assert.equal(root.uniqueKeys,undefined);
});

test('continuation tool output stays bound to the exact account, chat, request and deployment', async () => {
 const events = [
  { type: 'meta', chatId: 'chat' },
  { type: 'tool_use', id: 'action', name: 'run_action', input: { action: 'planner' } },
  { type: 'tool_result', id: 'action', name: 'run_action', ok: true, summary: 'Ran planner', data: { result: { today: true } } },
  { type: 'done', continuationSafe: true, stopReason: 'checkpoint' }
 ];
 await startBackgroundTask(request('saved'), async () => new Response(events.map(event => JSON.stringify(event)).join('\n') + '\n', { headers: { 'Content-Type': 'application/x-ndjson' } }));
 await Promise.all(pending);
 const readResults = (chat = 'chat', id = 'saved', req = request('next')) => readCheckpointToolResults(req, chat, id);
 assert.equal((await readResults()).length, 1);
 assert.deepEqual(await readResults('another-chat'), []);
 assert.deepEqual(await readResults('chat', 'another-request'), []);
 assert.deepEqual(await readResults('chat', 'saved', new Request('https://another.test/api/v1/lopu/chats/reply')), []);
 const endpoint = new Request(request('next')); endpoint.headers.set('x-test-endpoint', 'another');
 assert.deepEqual(await readResults('chat', 'saved', endpoint), []);
 user = { id: 'other', accountKind: 'user' };
 assert.deepEqual(await readResults(), []);
 user = { id: 'owner', accountKind: 'user' }; chatAccessible = false;
 assert.deepEqual(await readResults(), []);
 chatAccessible = true; rows[0].outputExpiresAt = new Date(0);
 assert.deepEqual(await readResults(), []);
});


test('personal-plan background admission never invokes Vercel Workflow for explicit or saved pins', async () => {
  admissionMode = 'throw'; // Any attempted Workflow admission would fail the send.
  for (const [index, body] of [
    { providerId: 'chatgpt-plan-test' },
    { chatId: 'saved-plan' }
  ].entries()) {
    savedProviderId = 'chatgpt-plan-test';
    let executed = 0;
    const response = await startBackgroundTask(request(`plan-${index}`, { text: 'Hi', requestId: `plan-${index}`, management: 'server', ...body }), async () => {
      executed++;
      return new Response('{"type":"done"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } });
    });
    assert.equal(response.status, 202);
    await Promise.all(pending);
    assert.equal(executed, 1);
    assert.equal(rows[index].crystal.management, 'client');
    assert.equal(rows[index].workflowInput, undefined);
  }
});

for (const claimed of [false, true]) test(`gateway promotion reconciles expired ${claimed ? 'claimed' : 'unclaimed'} workflow without replay`, async t => {
  const { row } = await pendingServerRoot();
  row.workflowGatewayDeploymentId = 'previous-owner'; row.deadlineAt = new Date(0);
  if (claimed) { row.workerStarted = true; row.activeWorkerRequestId = row.crystal.requestId; }
  const gateway = await import('../deployment/environmentGateway');
  const keys = ['THINGTIME_GATEWAY_ENVIRONMENT', 'THINGTIME_GATEWAY_ORIGIN', 'THINGTIME_GATEWAY_SECRET', 'THINGTIME_GATEWAY_DEPLOYMENT_ID'] as const;
  const before = keys.map(key => process.env[key]);
  process.env.THINGTIME_GATEWAY_ENVIRONMENT = 'preview'; process.env.THINGTIME_GATEWAY_ORIGIN = 'https://gateway.test';
  process.env.THINGTIME_GATEWAY_SECRET = 'synthetic'.repeat(8); process.env.THINGTIME_GATEWAY_DEPLOYMENT_ID = 'current-owner';
  t.mock.method(gateway.gatewayAuthority, 'current', async () => ({ owner: true, settings: gateway.getGatewaySettings()!, manifest: {} }) as any);
  try {
    assert.equal((await read(row.shareId)).status, 200);
    assert.equal(row.cancelRequested, true);
    assert.match(row.crystal.error, /gateway changed/i);
    assert.equal(row.workflowFinalStatus, 'needs-attention');
    assert.equal(row.workflowInput, undefined);
    if (claimed) { assert.ok(row.uniqueKeys); assert.equal(row.workflowFinalizedAt, undefined); }
    else { assert.equal(row.crystal.workflowStatus, 'needs-attention'); assert.equal(row.uniqueKeys, undefined); }
  } finally { keys.forEach((key, i) => { if (before[i] === undefined) delete process.env[key]; else process.env[key] = before[i]; }); }
});

const diagnostics = (id: string, headers: Record<string, string> = {}, origin = 'https://example.test') =>
  readBackgroundTasks(new Request(`${origin}/api/v1/lopu/tasks?id=${id}&diagnostics=1`, { headers: { 'X-Thingtime-Task-Owner': 'owner', ...headers } }));
test('diagnostics read expired evidence without output, reconciliation, finalization or mutation', async () => {
  await startBackgroundTask(request('diagnostic'), async () => new Response('PRIVATE-OUTPUT')); await Promise.all(pending);
  const root = rows[0], stamp = new Date('2026-10-01T00:00:00Z');
  Object.assign(root, { outputExpiresAt: new Date(0), deadlineAt: new Date(0), workerStarted: true,
    activeWorkerRequestId: 'child-request', workflowRunId: 'wrun_example', workflowGatewayDeploymentId: 'dpl_example',
    workflowFinalStatus: 'stopped', workflowInput: { sessionId: 'SECRET-GRANT', prompt: 'SECRET-PROMPT' }, uniqueKeys: ['SECRET-CLAIM'], endpoint: 'SECRET-ENDPOINT' });
  delete root.workerFinishedAt;
  root.crystal.workflowStatus = 'needs-attention'; root.crystal.stage = 'Waiting for worker to stop';
  const child = { ...root, shareId: 'child-task', rootTaskId: root.shareId, workerFinishedAt: stamp, crystal: { ...root.crystal, requestId: 'child-request' } }; rows.push(child);
  readProjections.length = 0;
  const before = JSON.stringify(rows), response = await diagnostics(child.shareId), result = await response.json(), evidence = result.diagnostics;
  assert.ok(readProjections.length >= 4);
  for (const projection of readProjections) {
    assert.ok(projection, 'every diagnostic DB read has an explicit inclusion projection');
    assert.equal(projection._id, 0);
    assert.ok(Object.entries(projection).filter(([key]) => key !== '_id').every(([, value]) => value === 1));
    assert.doesNotMatch(Object.keys(projection).join(','), /secure|workflowInput|endpoint|session|prompt|uniqueKeys/);
  }
  assert.equal(response.status, 200); assert.match(response.headers.get('cache-control')!, /private, no-store/);
  assert.equal(JSON.stringify(rows), before);
  assert.equal(evidence.rootTaskId, root.shareId); assert.equal(evidence.workflowRunId, 'wrun_example');
  assert.equal(evidence.workflowGatewayDeploymentId, 'dpl_example'); assert.equal(evidence.reservedWorker.id, child.shareId);
  assert.equal(evidence.reservedWorker.workerFinishedAt, stamp.toISOString()); assert.equal(evidence.unacknowledgedWorker.id, root.shareId);
  assert.equal(evidence.workflowFinalizedAt, null); assert.equal(evidence.rootWorker.workerFinishedAt, null);
  assert.equal(evidence.conversationClaimRecorded, true); assert.equal(evidence.consistency, 'non-atomic-read');
  assert.doesNotMatch(JSON.stringify(result), /SECRET|PRIVATE-OUTPUT|secure|workflowInput|prompt|endpoint/);
  assert.deepEqual(Object.keys(evidence).sort(), ['activeWorkerRequestId', 'consistency', 'conversationClaimRecorded', 'observedAt', 'reservedWorker', 'rootTaskId', 'rootWorker', 'taskId', 'unacknowledgedWorker', 'workflowFinalStatus', 'workflowFinalizedAt', 'workflowGatewayDeploymentId', 'workflowRunId'].sort());
});
test('diagnostics repeat owner, origin, selected data, chat and root/child membership fences', async () => {
  await startBackgroundTask(request('scoped-diagnostic'), async () => new Response('ok')); await Promise.all(pending); const root = rows[0];
  for (const headers of [{ Origin: 'https://foreign.test' }, { 'Sec-Fetch-Site': 'cross-site' }, { 'X-Thingtime-Task-Owner': 'other' }]) assert.equal((await diagnostics(root.shareId, headers)).status, 401);
  assert.equal((await diagnostics(root.shareId, { 'x-test-endpoint': 'other-db' })).status, 404);
  assert.equal((await diagnostics(root.shareId, {}, 'https://other.test')).status, 404);
  user = { id: 'other', accountKind: 'user' }; assert.equal((await diagnostics(root.shareId, { 'X-Thingtime-Task-Owner': 'other' })).status, 404); user = { id: 'owner', accountKind: 'user' };
  root.targetId = 'chat'; chatAccessible = false; assert.equal((await diagnostics(root.shareId)).status, 404); chatAccessible = true;
  root.activeWorkerRequestId = 'foreign-worker';
  for (const extra of [{ ownerId: 'other', shareId: 'foreign-child', rootTaskId: root.shareId }, { shareId: 'unrelated-child', rootTaskId: 'other-root' }, { taskScope: 'other-scope', shareId: 'scope-child', rootTaskId: root.shareId }]) rows.push({ ...root, ...extra, crystal: { ...root.crystal, requestId: 'foreign-worker' } });
  assert.equal((await (await diagnostics(root.shareId)).json()).diagnostics.reservedWorker, null);
  rows.push({ ...root, shareId: 'owned-child', rootTaskId: 'foreign-child' }); assert.equal((await diagnostics('owned-child')).status, 404);
  assert.equal((await readBackgroundTasks(new Request('https://example.test/api/v1/lopu/tasks?diagnostics=1'))).status, 400);
});
test('historical status and age cannot create worker or finalizer acknowledgment', async () => {
  await startBackgroundTask(request('legacy-diagnostic'), async () => new Response('ok')); await Promise.all(pending); const root = rows[0];
  delete root.workerStarted; delete root.workerFinishedAt; Object.assign(root, { deadlineAt: new Date(0), providerStatus: 'completed' });
  let evidence = (await (await diagnostics(root.shareId)).json()).diagnostics;
  assert.equal(evidence.rootWorker.workerStarted, null); assert.equal(evidence.rootWorker.workerFinishedAt, null); assert.equal(evidence.workflowFinalizedAt, null); assert.equal(evidence.workflowRunId, null);
  root.workerStarted = true; root.workerFinishedAt = new Date(); root.workflowFinalizedAt = new Date();
  evidence = (await (await diagnostics(root.shareId)).json()).diagnostics;
  assert.equal(evidence.rootWorker.workerFinishedAt, root.workerFinishedAt.toISOString()); assert.equal(evidence.workflowFinalizedAt, root.workflowFinalizedAt.toISOString());
});
