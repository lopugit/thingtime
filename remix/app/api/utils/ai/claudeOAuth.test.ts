import { isGatewayWorkIdle, reserveGatewayWorkShutdown } from '../deployment/environmentGateway';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createClaudeOAuthClient, claudeOAuthEnvironment, requireOAuthToken } from './claudeOAuth';
import { claudeOAuthPrompt } from './claudeOAuthPrompt';
import { claudeOAuthConfigured } from './claudeOAuthCore';
const token = 'sk-ant-oat-test-only';
const usage = { input_tokens: 12, output_tokens: 5, cache_creation_input_tokens: 2, cache_read_input_tokens: 3 };

test('OAuth runtime excludes API keys, alternate providers and host secrets', () => {
	assert.equal(claudeOAuthConfigured({ ANTHROPIC_API_KEY: 'old-paid-key', ANTHROPIC_AUTH_TOKEN: 'old-token' }), false);
	assert.equal(claudeOAuthConfigured({ CLAUDE_CODE_OAUTH_TOKEN: token }), true);
	assert.throws(() => requireOAuthToken('sk-ant-api03-rejected'), /API keys are not supported/);
	const env = claudeOAuthEnvironment(token, '/tmp/isolated', 999999);
	assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, token);
	assert.equal(env.HOME, '/tmp/isolated');
	assert.equal(env.CLAUDE_CODE_MAX_OUTPUT_TOKENS, '32000');
	for (const name of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'OPENAI_API_KEY', 'NODE_OPTIONS'])
		assert.equal(env[name], undefined);
});

test('SDK streaming adapter preserves text, model, effort and usage', async () => {
	const client = createClaudeOAuthClient({
		token,
		run: async function* (request, credential) {
			assert.equal(credential, token);
			assert.equal(request.model, 'claude-opus-5');
			assert.equal(request.output_config?.effort, 'high');
			yield { text: 'Hel' };
			yield { text: 'lo' };
			yield { usage };
		}
	});
	const stream = client.messages.stream({
		model: 'claude-opus-5',
		output_config: { effort: 'high' },
		max_tokens: 100,
		messages: [{ role: 'user', content: 'Hello' }]
	});
	let deltas = '';
	for await (const event of stream) if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') deltas += event.delta.text;
	const result = await stream.finalMessage();
	assert.equal(deltas, 'Hello');
	assert.equal(result.model, 'claude-opus-5');
	assert.deepEqual(result.content, [{ type: 'text', text: 'Hello' }]);
	assert.equal(result.usage.output_tokens, 5);
});

test('tool requests remain host-executed native blocks across split fences', async () => {
	const client = createClaudeOAuthClient({
		token,
		run: async function* () {
			yield { text: 'Building.\n```tt-' };
			yield { text: 'tool\n{"name":"create_page","input":' };
			yield { text: '{"name":"Test"}}\n```' };
			yield { usage };
		}
	});
	const result = await client.messages.create({
		model: 'claude-opus-5',
		max_tokens: 100,
		tools: [{ name: 'create_page', input_schema: { type: 'object' } }],
		messages: [{ role: 'user', content: 'Build' }]
	});
	assert.equal(result.stop_reason, 'tool_use');
	assert.equal(result.content[1].type, 'tool_use');
	assert.deepEqual((result.content[1] as any).input, { name: 'Test' });
});

test('OAuth failure fails the request and never makes an API-key network call', async () => {
	const client = createClaudeOAuthClient({
		token,
		run: async function* () {
			throw new Error('OAuth unavailable');
		}
	});
	await assert.rejects(client.messages.create({ model: 'claude-opus-5', max_tokens: 10, messages: [{ role: 'user', content: 'Hi' }] }));
});

test('streamed tool JSON excludes the outer fence envelope', async () => {
	const client = createClaudeOAuthClient({
		token,
		run: async function* () {
			for (const text of ['Before\n```tt-tool\n', '{"name":"echo","input":', '{"text":"OK","nested":{"x":1}}}', '\n```']) yield { text };
			yield { usage };
		}
	});
	const stream = client.messages.stream({
		model: 'claude-opus-5',
		max_tokens: 100,
		tools: [{ name: 'echo', input_schema: { type: 'object' } }],
		messages: [{ role: 'user', content: 'Use echo' }]
	});
	const result = await stream.finalMessage();
	assert.equal(result.stop_reason, 'tool_use');
	assert.deepEqual((result.content[1] as any).input, { text: 'OK', nested: { x: 1 } });
});

test('tool names split at every character stay intact and truncated calls fail', async () => {
	const make = (text: string) =>
		createClaudeOAuthClient({
			token,
			run: async function* () {
				for (const character of text) yield { text: character };
				yield { usage };
			}
		});
	const request = {
		model: 'claude-opus-5',
		max_tokens: 100,
		tools: [{ name: 'echo', input_schema: { type: 'object' as const } }],
		messages: [{ role: 'user' as const, content: 'Echo' }]
	};
	const result = await make('```tt-tool\n{"name":"echo","input":{"text":"OK"}}\n```').messages.stream(request).finalMessage();
	assert.equal((result.content[1] as any).name, 'echo');
	await assert.rejects(make('```tt-tool\n{"name":"echo","input":{"text":"O').messages.stream(request).finalMessage());
});

test('refusal and token-limit stops remain visible to moderation and tool loops', async () => {
	for (const stopReason of ['refusal', 'max_tokens']) {
		const client = createClaudeOAuthClient({
			token,
			run: async function* () {
				yield { text: 'Result' };
				yield { usage, stopReason };
			}
		});
		const result = await client.messages.create({ model: 'claude-opus-5', max_tokens: 10, messages: [{ role: 'user', content: 'Hi' }] });
		assert.equal(result.stop_reason, stopReason);
		assert.deepEqual(result.usage, usage);
	}
});

test('a complete tool at EOF needs no closing Markdown fence', async () => {
 const client = createClaudeOAuthClient({ token, run: async function* () {
  yield { text: 'Working…\n```tt-tool\n{"name":"echo","input":{"text":"OK"}}' };
  yield { usage };
 } });
 const result = await client.messages.stream({ model: 'claude-opus-5', max_tokens: 100,
  tools: [{ name: 'echo', input_schema: { type: 'object' } }], messages: [{ role: 'user', content: 'Echo' }] }).finalMessage();
 assert.equal(result.stop_reason, 'tool_use');
 assert.deepEqual((result.content[1] as any).input, { text: 'OK' });
});

test('token exhaustion retains partial text and never executes truncated tool arguments', async () => {
 const make = () => createClaudeOAuthClient({ token, run: async function* () {
  yield { text: 'Here is the plan.\n```tt-tool\n{"name":"echo","input":{"text":"unfinished' };
  yield { usage, stopReason: 'max_tokens' };
 } });
 const request = { model: 'claude-opus-5', max_tokens: 100,
  tools: [{ name: 'echo', input_schema: { type: 'object' as const } }], messages: [{ role: 'user' as const, content: 'Echo' }] };
 // The live stream showed the tool starting, but its block is never closed:
 // a tool loop only runs a tool_use whose content_block_stop arrived.
 const stream = make().messages.stream(request);
 const started = new Map<number, string>();
 const stopped: number[] = [];
 for await (const event of stream) {
  if (event.type === 'content_block_start' && event.content_block.type === 'tool_use') started.set(event.index, event.content_block.name);
  if (event.type === 'content_block_stop') stopped.push(event.index);
 }
 assert.deepEqual([...started.values()], ['echo']);
 assert.equal([...started.keys()].some(index => stopped.includes(index)), false);
 const result = await stream.finalMessage();
 assert.equal(result.stop_reason, 'max_tokens');
 assert.match((result.content[0] as any).text, /Here is the plan/);
 assert.deepEqual(result.usage, usage);
 // A whole (non-streamed) response never carries the cut-off call at all.
 const whole = await make().messages.create(request);
 assert.equal(whole.stop_reason, 'max_tokens');
 assert.equal(whole.content.some(block => block.type === 'tool_use'), false);
});

test('Claude Code reasoning streams as thinking deltas but stays out of the reply and the next hop', async () => {
 const client = createClaudeOAuthClient({ token, run: async function* () {
  yield { thinking: 'Sketching ' };
  yield { thinking: 'the couch.' };
  yield { text: 'Here you go.' };
  yield { usage };
 } });
 const request = { model: 'claude-opus-5', max_tokens: 100, messages: [{ role: 'user' as const, content: 'Draw' }] };
 const stream = client.messages.stream(request);
 let thinking = '';
 let reply = '';
 for await (const event of stream) {
  if (event.type === 'content_block_delta' && event.delta.type === 'thinking_delta') thinking += event.delta.thinking;
  if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') reply += event.delta.text;
 }
 assert.equal(thinking, 'Sketching the couch.');
 assert.equal(reply, 'Here you go.');
 const final = await stream.finalMessage();
 assert.deepEqual(final.content.map(block => block.type), ['thinking', 'text']);
 // create() keeps its text-first JSON shape for every other caller
 const whole = await createClaudeOAuthClient({ token, run: async function* () { yield { thinking: 'hmm' }; yield { text: 'Hi' }; yield { usage }; } }).messages.create(request);
 assert.deepEqual(whole.content, [{ type: 'text', text: 'Hi' }]);
 // a follow-up hop's prompt never replays earlier reasoning
 const prompt = claudeOAuthPrompt([{ role: 'user', content: 'Draw' }, { role: 'assistant', content: final.content }]);
 assert.doesNotMatch(JSON.stringify(prompt), /Sketching/);
 assert.match(JSON.stringify(prompt), /Here you go/);
});

test('tools open as soon as the name is complete and stream exact input prefixes', async () => {
 const input = { name: 'Couch', blocks: [{ id: 'a', type: 'text', text: 'say "hi" } ]' }] };
 const fence = '```tt-tool\n' + JSON.stringify({ name: 'create_page', input }) + '\n```';
 const client = createClaudeOAuthClient({ token, run: async function* () {
  yield { text: 'Building.\n' };
  for (let index = 0; index < fence.length; index += 7) yield { text: fence.slice(index, index + 7) };
  yield { text: '\nDone.' };
  yield { usage };
 } });
 const stream = client.messages.stream({ model: 'claude-opus-5', max_tokens: 100,
  tools: [{ name: 'create_page', input_schema: { type: 'object' } }], messages: [{ role: 'user', content: 'Build' }] });
 const order: string[] = [];
 let partial = '';
 for await (const event of stream) {
  if (event.type === 'content_block_start') order.push(`start:${event.content_block.type}${event.content_block.type === 'tool_use' ? `:${event.content_block.name}` : ''}`);
  if (event.type === 'content_block_delta' && event.delta.type === 'input_json_delta') {
   partial += event.delta.partial_json;
   order.push('input');
  }
  if (event.type === 'content_block_stop') order.push(`stop:${event.index}`);
 }
 // the tool block opens with its full name, streams more than one input
 // delta, and closes before the trailing text — not at the end of the run
 assert.equal(order.filter(entry => entry === 'start:tool_use:create_page').length, 1);
 assert.ok(order.filter(entry => entry === 'input').length > 1);
 assert.ok(order.indexOf('stop:1') < order.indexOf('stop:0'));
 assert.equal(partial, JSON.stringify(input));
 const result = await stream.finalMessage();
 assert.equal(result.stop_reason, 'tool_use');
 assert.deepEqual((result.content[1] as any).input, input);
 assert.equal((result.content[0] as any).text, 'Building.\n\nDone.');
});

for (const label of ['json tt-tool', 'tt-tool json', '\tjson\t tt-tool  ', 'TT-TOOL']) {
 test(`OAuth adapts the ${JSON.stringify(label)} tool fence even at single-character chunk boundaries`, async () => {
  const client = createClaudeOAuthClient({ token, run: async function* () {
   for (const text of `Reading.\n\`\`\`${label}\n{"name":"get_thing","input":{"id":"planner","path":"/render","offset":8000,"revision":"${'a'.repeat(64)}"}}\n\`\`\``) yield { text };
   yield { usage };
  } });
  const result = await client.messages.stream({ model: 'claude-opus-5', max_tokens: 100,
   tools: [{ name: 'get_thing', input_schema: { type: 'object' } }], messages: [{ role: 'user', content: 'Continue' }] }).finalMessage();
  assert.equal(result.stop_reason, 'tool_use');
  const tools = result.content.filter(block => block.type === 'tool_use');
  assert.equal(tools.length, 1);
  assert.equal((tools[0] as any).input.offset, 8000);
  assert.equal((result.content[0] as any).text.trim(), 'Reading.');
 });
}

test('ordinary JSON examples and tool-result fences never become executable tools', async () => {
 for (const label of ['json', 'tt-tool-result', 'json tt-tool-result']) {
  const output = `\`\`\`${label}\n{"name":"echo","input":{"text":"example"}}\n\`\`\``;
  const client = createClaudeOAuthClient({ token, run: async function* () { for (const text of output) yield { text }; yield { usage }; } });
  const result = await client.messages.stream({ model: 'claude-opus-5', max_tokens: 100,
   tools: [{ name: 'echo', input_schema: { type: 'object' } }], messages: [{ role: 'user', content: 'Explain' }] }).finalMessage();
  assert.equal(result.stop_reason, 'end_turn');
  assert.equal(result.content.some(block => block.type === 'tool_use'), false);
  assert.equal((result.content[0] as any).text, output);
 }
});

test('backticks in JSON string arguments are data, including across split chunks', async () => {
 const input = { text: '```json\n{"label":"quoted"}\n```' };
 const client = createClaudeOAuthClient({ token, run: async function* () {
  for (const text of '```json tt-tool\n' + JSON.stringify({ name: 'echo', input }) + '\n```') yield { text };
  yield { usage };
 } });
 const result = await client.messages.stream({ model: 'claude-opus-5', max_tokens: 100,
  tools: [{ name: 'echo', input_schema: { type: 'object' } }], messages: [{ role: 'user', content: 'Echo source' }] }).finalMessage();
 assert.deepEqual((result.content[1] as any).input, input);
});

for (const cleanupFails of [false, true]) test(`cancelled Claude producer retains shutdown admission through ${cleanupFails ? 'rejected' : 'successful'} cleanup`, async () => {
 let started!: () => void;
 const entered = new Promise<void>(resolve => { started = resolve; });
 let release!: () => void;
 const cleanup = new Promise<void>(resolve => { release = resolve; });
 let cleaning!: () => void;
 const cleanupStarted = new Promise<void>(resolve => { cleaning = resolve; });
 const client = createClaudeOAuthClient({ token, run: async function* (_request, _credential, signal) {
  try {
   yield { text: 'Started' };
   started();
   await new Promise<void>(resolve => { if (signal.aborted) resolve(); else signal.addEventListener('abort', () => resolve(), { once: true }); });
   throw new Error('producer aborted');
  } finally {
   cleaning();
   await cleanup;
   if (cleanupFails) throw new Error('cleanup failed');
  }
 } });
 const stream = client.messages.stream({ model: 'claude-opus-5', max_tokens: 10, messages: [{ role: 'user', content: 'Hi' }] });
 const result = stream.finalMessage().catch(error => error);
 await entered;
 assert.equal(reserveGatewayWorkShutdown(), null);
 stream.abort();
 await cleanupStarted;
 assert.equal(isGatewayWorkIdle(), false);
 assert.equal(reserveGatewayWorkShutdown(), null);
 release();
 await result;
 await new Promise<void>(resolve => setImmediate(resolve));
 assert.equal(isGatewayWorkIdle(), true);
 const reservation = reserveGatewayWorkShutdown();
 assert.ok(reservation);
 reservation.release();
});
