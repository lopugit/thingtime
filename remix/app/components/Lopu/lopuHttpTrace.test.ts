import assert from 'node:assert/strict';
import { test } from 'node:test';

import { observeAiTask, type AiTaskFrame } from './aiTaskTransport';
import { readNdjson } from './lopuChatStream';
import {
	beginLopuHttpTrace,
	clearLopuHttpTraces,
	dropLopuHttpTrace,
	endLopuHttpTrace,
	getLopuHttpTrace,
	getLopuHttpTraceVersion,
	isLopuHttpTraceActive,
	recordLopuHttpExchange,
	recordLopuStreamLine,
	retainLopuHttpTraces,
	traceLopuDirectFetch
} from './lopuHttpTrace';
import {
	createLopuExchangeRecorder,
	createLopuStreamMasker,
	describeLopuExchangeRequest,
	describeLopuExchangeResult,
	describeLopuExchangeStatus,
	formatLopuExchangeText,
	formatLopuTraceText,
	lopuHeaderList,
	lopuStreamLine,
	maskLopuJsonSecrets,
	summarizeLopuStream,
	type LopuHttpExchange
} from './lopuHttpTraceCore';

const input = { url: '/api/v1/lopu/chats/reply', method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"text":"hello","requestId":"req-1","confirmations":[{"key":"k","token":"grant-secret"}]}', ownerId: 'owner', requestId: 'req-1' };
const task = { id: 'task-12345678', status: 'completed', responseStatus: 200, contentType: 'application/x-ndjson' };

test('credential-like JSON values are masked with the same length; counts and code stay readable', () => {
	const text = '{"token":"abc\\"def","apiKey":"k1","usage":{"inputTokens":12},"code":"LOPU_NO_CREDITS","accessToken":"zz"}';
	const masked = maskLopuJsonSecrets(text);
	assert.equal(masked.length, text.length);
	assert.doesNotMatch(masked, /abc|def|k1|"zz"/);
	assert.match(masked, /"inputTokens":12/);
	assert.match(masked, /"code":"LOPU_NO_CREDITS"/);
	assert.deepEqual(JSON.parse(masked).usage, { inputTokens: 12 });
});

test('the stream masker hides a grant token split across chunk edges, key and value alike', () => {
	const stream = '{"type":"delta","text":"hi"}\n{"type":"confirm","key":"k","token":"SECRETVALUE","name":"delete_thing"}\n{"type":"done"}\n';
	for (const cuts of [[40, 60], [55, 70], [48, 49, 50, 51, 52, 53, 80]]) {
		const mask = createLopuStreamMasker();
		const pieces: string[] = [];
		let start = 0;
		for (const cut of [...cuts, stream.length]) {
			pieces.push(mask(stream.slice(start, cut)));
			start = cut;
		}
		const joined = pieces.join('');
		assert.equal(joined.length, stream.length, `cuts ${cuts}`);
		assert.doesNotMatch(joined, /SECRET|VALUE/, `cuts ${cuts}`);
		for (const piece of pieces) assert.doesNotMatch(piece, /SEC|CRE|RET|VAL|LUE/, `piece ${piece}`);
		assert.match(joined, /"name":"delete_thing"/);
	}
});

test('credential headers are masked and header lists are sorted', () => {
	assert.deepEqual(lopuHeaderList({ 'X-Thingtime-Task-Owner': 'owner', Authorization: 'Bearer abcdefghijkl', Accept: 'application/x-ndjson' }), [
		['accept', 'application/x-ndjson'],
		['authorization', '••••••••'],
		['x-thingtime-task-owner', 'owner']
	]);
});

test('the task transport reports every request and response when tracing, and nothing otherwise', async () => {
	const output = '{"type":"meta","chatId":"chat-1"}\n{"type":"confirm","id":"t","name":"delete_thing","key":"k","token":"grant-secret","summary":"x"}\n{"type":"done","stopReason":"end_turn"}\n';
	const fetcher = async (url: string | URL | Request) => {
		if (String(url) === input.url) return Response.json({ ok: true, task: { ...task, status: 'running' } }, { status: 202 });
		return Response.json({ ok: true, ownerId: 'owner', task, output, offset: output.length, length: output.length }, { headers: { 'Cache-Control': 'no-store' } });
	};
	const untraced: AiTaskFrame[] = [];
	await observeAiTask(input, (frame) => untraced.push(frame), fetcher as typeof fetch);
	assert.deepEqual(
		untraced.map((frame) => frame.type),
		['head', 'chunk', 'end']
	);

	const frames: AiTaskFrame[] = [];
	await observeAiTask({ ...input, trace: true }, (frame) => frames.push(frame), fetcher as typeof fetch);
	const latest = new Map<string, LopuHttpExchange>();
	for (const frame of frames) if (frame.type === 'http') latest.set(frame.exchange.id, frame.exchange);
	const exchanges = [...latest.values()];
	assert.deepEqual(
		exchanges.map((exchange) => [exchange.role, exchange.method, exchange.status, exchange.statusText]),
		[
			['start', 'POST', 202, 'Accepted'],
			['poll', 'GET', 200, 'OK']
		]
	);
	// the stream itself is unchanged by tracing
	assert.equal(frames.filter((frame) => frame.type === 'chunk').map((frame) => (frame as { text: string }).text).join(''), output);
	const [start, poll] = exchanges;
	assert.doesNotMatch(start.requestBody!, /grant-secret/);
	assert.match(start.requestBody!, /"text":"hello"/);
	assert.deepEqual(start.requestHeaders.find(([name]) => name === 'x-thingtime-background-id'), ['x-thingtime-background-id', 'req-1']);
	assert.doesNotMatch(poll.responseBody!, /grant-secret/);
	assert.equal(JSON.parse(poll.responseBody!).output.length, output.length);
	assert.match(describeLopuExchangeResult(start), /task task-12345678 running/);
	assert.match(describeLopuExchangeResult(poll), /task task-12345678 completed · \+\d+ chars · read \d+ of \d+/);
	assert.equal(describeLopuExchangeRequest(poll), `GET /api/v1/lopu/tasks?id=task-12345678&offset=0`);
	assert.ok(exchanges.every((exchange) => typeof exchange.durationMs === 'number'));
});

test('a failed observation keeps the response it got and notes the failure', async () => {
	const frames: AiTaskFrame[] = [];
	let reads = 0;
	await observeAiTask(
		{ ...input, trace: true },
		(frame) => frames.push(frame),
		(async (url: string) => {
			if (url === input.url) return Response.json({ task }, { status: 202 });
			if (++reads === 1) return Response.json({ ok: false, error: 'Busy' }, { status: 503 });
			return Response.json({ ownerId: 'owner', task, output: '{"type":"done"}\n', offset: 16, length: 16 });
		}) as typeof fetch,
		async () => {}
	);
	const latest = new Map<string, LopuHttpExchange>();
	for (const frame of frames) if (frame.type === 'http') latest.set(frame.exchange.id, frame.exchange);
	const failed = [...latest.values()].find((exchange) => exchange.status === 503)!;
	assert.equal(describeLopuExchangeStatus(failed), '503 Service Unavailable');
	assert.equal(failed.error, 'Task status is temporarily unavailable.');
	assert.match(formatLopuExchangeText(failed), /← HTTP 503 Service Unavailable[\s\S]*"error": "Busy"[\s\S]*✗ Task status is temporarily unavailable\./);
});

test('the store keeps one trace per reply, upserts exchanges by id and follows the turn lifecycle', async () => {
	clearLopuHttpTraces();
	assert.equal(isLopuHttpTraceActive('a'), false);
	beginLopuHttpTrace('a');
	beginLopuHttpTrace('b');
	assert.equal(isLopuHttpTraceActive('a'), true);
	const record = createLopuExchangeRecorder((exchange) => recordLopuHttpExchange('a', exchange));
	const handle = record('start', 'post', '/api/v1/lopu/chats/reply?token=abc', { body: '{"token":"x"}' });
	const before = getLopuHttpTraceVersion('a');
	handle.respond({ status: 202, statusText: '', headers: new Headers({ 'content-type': 'application/json' }) }, '{"ok":true}');
	assert.ok(getLopuHttpTraceVersion('a') > before);
	const trace = getLopuHttpTrace('a')!;
	assert.equal(trace.exchanges.length, 1);
	assert.equal(trace.exchanges[0].status, 202);
	assert.equal(trace.exchanges[0].method, 'POST');
	assert.match(trace.exchanges[0].url, /token=•••/);
	recordLopuStreamLine('a', '{"type":"delta","text":"Hel"}');
	recordLopuStreamLine('a', '{"type":"delta","text":"lo"}');
	recordLopuStreamLine('a', '{"type":"tool_use_start","id":"t","name":"patch_page"}');
	recordLopuStreamLine('a', 'not json');
	assert.deepEqual(
		trace.stream.map((row) => [row.type, row.count, row.text]),
		[
			['delta', 2, 'Hello'],
			['tool_use_start', 1, 'patch_page'],
			['invalid', 1, 'not json']
		]
	);
	endLopuHttpTrace('a');
	assert.equal(isLopuHttpTraceActive('a'), false);
	assert.ok(getLopuHttpTrace('a'));
	retainLopuHttpTraces(['a']);
	assert.equal(getLopuHttpTrace('b'), null);
	dropLopuHttpTrace('a');
	assert.equal(getLopuHttpTrace('a'), null);
	// recording without a begun trace is a no-op
	recordLopuStreamLine('a', '{"type":"done"}');
	assert.equal(getLopuHttpTrace('a'), null);
});

test('a streamed (direct) reply is teed: the reader sees every byte and the trace records the masked body', async () => {
	clearLopuHttpTraces();
	const body = '{"type":"meta","chatId":"c"}\n{"type":"confirm","token":"grant-secret","name":"x"}\n{"type":"done"}\n';
	const fetcher = (async () =>
		new Response(
			new ReadableStream({
				start(controller) {
					const bytes = new TextEncoder().encode(body);
					controller.enqueue(bytes.slice(0, 50));
					controller.enqueue(bytes.slice(50));
					controller.close();
				}
			}),
			{ status: 200, headers: { 'content-type': 'application/x-ndjson' } }
		)) as typeof fetch;
	const init = { method: 'POST', body: JSON.stringify({ requestId: 'direct-1', text: 'hi' }), headers: { 'Content-Type': 'application/json' } };
	// no trace begun: untouched
	const plain = await traceLopuDirectFetch('/api/v1/lopu/chats/reply', init, fetcher);
	assert.equal(await plain.text(), body);
	assert.equal(getLopuHttpTrace('direct-1'), null);

	beginLopuHttpTrace('direct-1');
	const response = await traceLopuDirectFetch('/api/v1/lopu/chats/reply', init, fetcher);
	const types: string[] = [];
	await readNdjson(response, (event) => types.push(event.type), undefined, (line) => recordLopuStreamLine('direct-1', line));
	assert.deepEqual(types, ['meta', 'confirm', 'done']);
	await new Promise((resolve) => setTimeout(resolve, 10));
	const trace = getLopuHttpTrace('direct-1')!;
	assert.equal(trace.exchanges.length, 1);
	const [exchange] = trace.exchanges;
	assert.equal(exchange.role, 'direct');
	assert.equal(exchange.status, 200);
	assert.equal(exchange.streaming, false);
	assert.equal(exchange.responseBody!.length, body.length);
	assert.doesNotMatch(exchange.responseBody!, /grant-secret/);
	assert.equal(trace.lines.length, 3);
	assert.doesNotMatch(trace.lines[1].line, /grant-secret/);
	assert.match(describeLopuExchangeResult(exchange), /NDJSON stream · \d+ chars/);
	const copied = formatLopuTraceText(trace);
	assert.match(copied, /→ POST \/api\/v1\/lopu\/chats\/reply/);
	assert.match(copied, /stream \(3 NDJSON lines\)/);
	assert.doesNotMatch(copied, /grant-secret/);
	clearLopuHttpTraces();
});

test('the short stream folds tool input and describes terminal events', () => {
	const lines = [
		'{"type":"meta","label":"Claude Opus 5","provider":"anthropic","chatId":"abcdef123456"}',
		'{"type":"tool_input_delta","id":"t","name":"patch_page","partial":"{\\"ops\\":"}',
		'{"type":"tool_input_delta","id":"t","name":"patch_page","partial":"[]}"}',
		'{"type":"tool_result","id":"t","name":"patch_page","ok":true,"summary":"Added 3 blocks"}',
		'{"type":"done","stopReason":"end_turn","usage":{"inputTokens":1200,"outputTokens":34}}'
	].map((line, index) => lopuStreamLine(index, index, line));
	assert.deepEqual(
		summarizeLopuStream(lines).map((row) => [row.type, row.count, row.text]),
		[
			['meta', 1, 'Claude Opus 5 · anthropic · chat abcdef12'],
			['tool_input_delta', 2, 'patch_page {"ops":[]}'],
			['tool_result', 1, 'patch_page ✓ Added 3 blocks'],
			['done', 1, 'end_turn · 1,200 in / 34 out tokens']
		]
	);
});
