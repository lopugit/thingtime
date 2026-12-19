import { withGatewayWork } from '../deployment/environmentGateway';
import { isModelUnavailableError } from './modelDiscovery';
import { claudeOAuthPrompt } from './claudeOAuthPrompt';
import Anthropic from '@anthropic-ai/sdk';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveClaudeRuntime } from './claudeRuntime';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { createTtToolTextParser } from '../lopu/toolTextParser';
import type { LopuProviderEvent } from '../lopu/chatEvents';

export { claudeOAuthConfigured } from './claudeOAuthCore';

export async function resolveClaudeOAuthTokens(env: NodeJS.ProcessEnv = process.env): Promise<string[]> {
	if (env.THINGTIME_ADMIN_VAULT_KEY?.trim()) {
		const { fetchLopuCredentialBundle } = await import('../ciControl/credentialVault');
		const entries = await fetchLopuCredentialBundle('Anthropic');
		if (entries.length) return entries.map((entry) => requireOAuthToken(entry.value));
	}
	return [requireOAuthToken(env.CLAUDE_CODE_OAUTH_TOKEN_THINGTIME || env.CLAUDE_CODE_OAUTH_TOKEN || '')];
}

export async function resolveClaudeOAuthToken(env: NodeJS.ProcessEnv = process.env): Promise<string> {
	return (await resolveClaudeOAuthTokens(env))[0];
}

export function requireOAuthToken(value: string): string {
	const token = value.trim();
	if (!token.startsWith('sk-ant-oat'))
		throw new Error('Configure a Claude OAuth token in the admin credential vault. Anthropic API keys are not supported.');
	return token;
}

// Allowlist rather than inheriting the server environment: no API keys,
// alternate endpoints, provider flags, project secrets, hooks, or user settings.
export const claudeOAuthEnvironment = (token: string, directory: string, maxTokens: number): NodeJS.ProcessEnv => ({
	PATH: process.env.PATH,
	LANG: 'en_US.UTF-8',
	HOME: directory,
	TMPDIR: directory,
	CLAUDE_CONFIG_DIR: directory,
	CLAUDE_CODE_OAUTH_TOKEN: requireOAuthToken(token),
	CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(Math.max(1, Math.min(maxTokens, 32000))),
	DISABLE_AUTOUPDATER: '1',
	DISABLE_TELEMETRY: '1',
	DISABLE_ERROR_REPORTING: '1'
});

type TextRequest = {
	stream?: boolean;
	model: string;
	system?: unknown;
	messages: any[];
	tools?: any[];
	tool_choice?: { type?: string };
	max_tokens?: number;
	output_config?: { effort?: string };
	speed?: string;
};
export type ClaudeOAuthEvent =
	| { text: string }
	// Claude Code's own reasoning stream (stream-json partial messages). It is
	// progress for the viewer only: it never enters the transcript or a tool.
	| { thinking: string }
	| {
			usage: { input_tokens: number; output_tokens: number; cache_creation_input_tokens: number; cache_read_input_tokens: number };
			stopReason?: string;
	  };

export async function* runClaudeOAuth(request: TextRequest, token: string, signal?: AbortSignal): AsyncGenerator<ClaudeOAuthEvent> {
	signal?.throwIfAborted();
	const binary = await resolveClaudeRuntime();
	const directory = await mkdtemp(join(tmpdir(), 'thingtime-claude-'));
	const system =
		typeof request.system === 'string' ? request.system : Array.isArray(request.system) ? request.system.map((b) => b.text || '').join('\n') : '';
	const tools = request.tool_choice?.type === 'none' ? [] : request.tools || [];
	const toolPrompt = tools.length
		? `\nThe host executes these tools, never Claude Code built-in tools. To call one, output a fenced tt-tool block containing exactly {"name":"tool_name","input":{...}}. Text outside fences is shown to the user. Stop after emitting tool calls and wait for their results. Available tools: ${JSON.stringify(
				tools
		  )}`
		: '\nReply with text only; do not emit tt-tool blocks.';
	try {
		signal?.throwIfAborted();
		await writeFile(join(directory, 'system.txt'), system + toolPrompt, { mode: 0o600 });
	} catch (error) {
		await rm(directory, { recursive: true, force: true });
		throw error;
	}
	const prompt = claudeOAuthPrompt(request.messages);
	const args = [
		'-p',
		'--input-format',
		'stream-json',
		'--output-format',
		'stream-json',
		'--verbose',
		'--include-partial-messages',
		'--model',
		request.model,
		'--tools',
		'',
		'--strict-mcp-config',
		'--mcp-config',
		'{"mcpServers":{}}',
		'--setting-sources',
		'',
		'--disable-slash-commands',
		'--no-session-persistence',
		'--max-turns',
		'1',
		'--system-prompt-file',
		join(directory, 'system.txt')
	];
	if (request.output_config?.effort) args.push('--effort', request.output_config.effort === 'medium' ? 'medium' : request.output_config.effort);
	if (request.speed === 'fast') args.push('--settings', '{"fastMode":true}');
	const child = spawn(binary, args, {
		cwd: directory,
		env: claudeOAuthEnvironment(token, directory, request.max_tokens || 4096),
		stdio: ['pipe', 'pipe', 'pipe']
	});
	let timedOut = false;
	const stop = () => child.kill('SIGTERM');
	const timer = setTimeout(() => {
		timedOut = true;
		stop();
	}, 230_000);
	const killTimer = setTimeout(() => child.kill('SIGKILL'), 235_000);
	signal?.addEventListener('abort', stop, { once: true });
	// Never forward CLI diagnostics: they can contain prompts or credentials.
	child.stderr.resume();
	const closed = new Promise<number | null>((resolve, reject) => {
		child.once('error', reject);
		child.once('close', resolve);
	});
	closed.catch(() => {});
	child.stdin.on('error', () => {});
	child.stdin.end(JSON.stringify(prompt) + '\n');
	let result: any;
	let bytes = 0;
	let stopReason: string | undefined;
	try {
		for await (const line of createInterface({ input: child.stdout })) {
			signal?.throwIfAborted();
			bytes += Buffer.byteLength(line);
			if (bytes > 4 * 1024 * 1024) throw new Error('Claude OAuth response exceeded the limit.');
			let event: any;
			try {
				event = JSON.parse(line);
			} catch {
				continue;
			}
			if (event.type === 'stream_event' && event.event?.type === 'message_delta') stopReason = event.event.delta?.stop_reason;
			if (event.type === 'stream_event' && event.event?.type === 'message_start') {
				const actualModel = event.event.message?.model;
				if (actualModel && actualModel !== request.model && !actualModel.startsWith(`${request.model}-`))
					throw new Error('Claude returned a different model from the selected model.');
			}
			if (event.type === 'stream_event' && event.event?.type === 'content_block_delta' && event.event.delta?.type === 'text_delta')
				yield { text: event.event.delta.text };
			if (event.type === 'stream_event' && event.event?.type === 'content_block_delta' && event.event.delta?.type === 'thinking_delta' && typeof event.event.delta.thinking === 'string' && event.event.delta.thinking)
				yield { thinking: event.event.delta.thinking };
			if (event.type === 'result') result = event;
		}
		const code = await closed;
		signal?.throwIfAborted();
		if (timedOut) throw new Error('Claude reached the time limit before finishing the reply.');
        if (code !== 0 || !result || result.is_error) {
            const diagnostic = [result?.result, ...(Array.isArray(result?.errors) ? result.errors : [])].filter((value) => typeof value === 'string').join(' ').slice(0, 4000);
            if (isModelUnavailableError({ status: 404, message: diagnostic })) {
                throw Object.assign(new Error('The selected Claude model is unavailable. Refresh the model list and choose a current model.'), { code: 'model_not_available', status: 404 });
            }
            throw new Error('Claude OAuth could not complete this request. Check the credential and Claude Code allowance.');
        }
		const usage = result.usage || {};
		yield {
			usage: {
				input_tokens: usage.input_tokens || 0,
				output_tokens: usage.output_tokens || 0,
				cache_creation_input_tokens: usage.cache_creation_input_tokens || 0,
				cache_read_input_tokens: usage.cache_read_input_tokens || 0
			},
			stopReason
		};
	} finally {
		stop();
		if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
		await closed.catch(() => {});
		clearTimeout(timer);
		clearTimeout(killTimer);
		signal?.removeEventListener('abort', stop);
		await rm(directory, { recursive: true, force: true });
	}
}

// SDK protocol adapter, with an entirely local fetch transport. The SDK never
// sends an Anthropic API request or receives the OAuth secret. Existing native
// tool loops, usage accounting and cancellation keep their established shape.
export function createClaudeOAuthClient(options: { token?: string; env?: NodeJS.ProcessEnv; run?: typeof runClaudeOAuth } = {}): Anthropic {
	const localFetch: typeof fetch = async (_url, init) => {
		const request = JSON.parse(String(init?.body)) as TextRequest;
		const tokens = options.token ? [requireOAuthToken(options.token)] : await resolveClaudeOAuthTokens(options.env);
		const run = options.run || runClaudeOAuth;
		const id = `msg_${randomUUID()}`;
		// JSON (create) responses carry text and completed tool blocks, as before.
		const blocks: any[] = [];
		const parser = createTtToolTextParser({
			nextId: () => `tool_${randomUUID()}`,
			mode: request.tool_choice?.type === 'none' ? 'drop' : 'execute',
			strict: true
		});
		const encode = new TextEncoder();
		const abort = new AbortController();
		const signal = init?.signal ? AbortSignal.any([init.signal, abort.signal]) : abort.signal;
		let usage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
		let stopReason = 'end_turn';
		const tools = new Map<string, { index: number; block: any; streamed: string; done: boolean }>();
		const stream = new ReadableStream<Uint8Array>({
			start: controller => withGatewayWork(async () => {
				const send = (event: any) => controller.enqueue(encode.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`));
				// SSE blocks open in arrival order, like the Messages API: reasoning
				// as it streams, a tool as soon as its name is complete, its input as
				// exact JSON prefixes, and each tool closes the moment its fence does.
				let nextIndex = 0;
				let text: { index: number; block: any } | null = null;
				let thinkingIndex = -1;
				const open = (content_block: any) => {
					const index = nextIndex++;
					send({ type: 'content_block_start', index, content_block });
					return index;
				};
				const textBlock = () => {
					if (!text) {
						const block = { type: 'text', text: '' };
						blocks.push(block);
						text = { index: open({ type: 'text', text: '' }), block };
					}
					return text;
				};
				const inconsistent = () => new Error('Claude returned inconsistent tool arguments.');
				const emit = (event: LopuProviderEvent) => {
					if (event.type === 'text') {
						const target = textBlock();
						target.block.text += event.text;
						send({ type: 'content_block_delta', index: target.index, delta: { type: 'text_delta', text: event.text } });
					} else if (event.type === 'tool_use_start') {
						if (tools.has(event.id)) return;
						if (!request.tools?.some((tool) => tool.name === event.name)) throw new Error('Claude requested an unavailable tool.');
						textBlock();
						const block = { type: 'tool_use', id: event.id, name: event.name, input: {} };
						blocks.push(block);
						tools.set(event.id, { index: open({ type: 'tool_use', id: event.id, name: event.name, input: {} }), block, streamed: '', done: false });
					} else if (event.type === 'tool_input_delta') {
						const tool = tools.get(event.id);
						if (!tool || tool.done || !event.partial) return;
						tool.streamed += event.partial;
						send({ type: 'content_block_delta', index: tool.index, delta: { type: 'input_json_delta', partial_json: event.partial } });
					} else if (event.type === 'tool_use') {
						if (!tools.has(event.id)) emit({ type: 'tool_use_start', id: event.id, name: event.name });
						const tool = tools.get(event.id)!;
						if (tool.done || tool.block.name !== event.name) throw inconsistent();
						const json = JSON.stringify(event.input);
						if (!tool.streamed) {
							tool.streamed = json;
							send({ type: 'content_block_delta', index: tool.index, delta: { type: 'input_json_delta', partial_json: json } });
						} else {
							// What the SDK accumulated must be exactly what executes; a
							// mismatch fails the reply instead of running other arguments.
							let streamed: unknown;
							try {
								streamed = JSON.parse(tool.streamed);
							} catch {
								throw inconsistent();
							}
							if (JSON.stringify(streamed) !== json) throw inconsistent();
						}
						tool.block.input = event.input;
						tool.done = true;
						send({ type: 'content_block_stop', index: tool.index });
					}
				};
				const think = (thinking: string) => {
					if (thinkingIndex < 0) thinkingIndex = open({ type: 'thinking', thinking: '', signature: '' });
					send({ type: 'content_block_delta', index: thinkingIndex, delta: { type: 'thinking_delta', thinking } });
				};
				try {
					send({
						type: 'message_start',
						message: { id, type: 'message', role: 'assistant', model: request.model, content: [], stop_reason: null, stop_sequence: null, usage }
					});
					for (let slot = 0; slot < tokens.length; slot++) {
						// Reasoning alone is not reply output: a credential that fails
						// before any text may still hand over to the next one.
						let emitted = false;
						try {
							for await (const event of run(request, tokens[slot], signal)) {
								if ('text' in event) {
									emitted ||= Boolean(event.text);
									for (const parsed of parser.push(event.text)) emit(parsed);
								} else if ('thinking' in event) {
									if (event.thinking) think(event.thinking);
								} else {
									usage = event.usage;
									stopReason = event.stopReason || 'end_turn';
								}
							}
							break;
						} catch (error) {
							if (emitted || signal.aborted || slot === tokens.length - 1) throw error;
						}
					}
					try { for (const event of parser.finish()) emit(event); }
                    catch (error) {
                        // Token exhaustion may cut JSON halfway through a tool. Its
                        // block stays open and is never closed, so no tool loop runs
                        // truncated arguments; retain text and the real stop reason
                        // so the chat offers Continue instead of a false connection
                        // failure. Other malformed output still fails.
                        if (stopReason !== 'max_tokens') throw error;
                    }
					for (const index of [text?.index ?? -1, thinkingIndex].filter((index) => index >= 0).sort((a, b) => a - b)) send({ type: 'content_block_stop', index });
					send({
						type: 'message_delta',
						delta: { stop_reason: parser.calls().length && stopReason === 'end_turn' ? 'tool_use' : stopReason, stop_sequence: null },
						usage
					});
					send({ type: 'message_stop' });
					controller.close();
				} catch (error) {
					controller.error(error);
				}
			}),
			cancel() {
				abort.abort();
			}
		});
		if (request.stream) return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
		// SDK create() uses JSON; draining the same stream shares all bounds/errors.
		await new Response(stream).text();
		return Response.json({
			id,
			type: 'message',
			role: 'assistant',
			model: request.model,
			// a tool cut off by the token limit never becomes an executable block
			content: blocks.filter((block) => block.type !== 'tool_use' || tools.get(block.id)?.done),
			stop_reason: parser.calls().length && stopReason === 'end_turn' ? 'tool_use' : stopReason,
			stop_sequence: null,
			usage
		});
	};
	return new Anthropic({
		apiKey: null,
		authToken: 'local-oauth-runtime',
		baseURL: 'http://localhost/claude-oauth',
		maxRetries: 0,
		fetch: localFetch
	});
}
