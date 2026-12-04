import { parsePartialJson } from '~/utils/partialJson';
import type { LopuProviderEvent } from './chatEvents';

export type TtToolTextParser = {
	push: (chunk: string) => LopuProviderEvent[];
	finish: () => LopuProviderEvent[];
	calls: () => Array<{ id: string; name: string; input: unknown }>;
	rawText: () => string;
};

// Accept the two common language-label variants, but never ordinary JSON
// examples or tt-tool-result fences. Wait for the full opening line so split
// chunks cannot turn "tt-tool-result" into an executable "tt-tool" prefix.
const FENCE_OPEN = /```[ \t]*(?:json[ \t]+tt-tool|tt-tool(?:[ \t]+json)?)[ \t]*(?:\r?\n|(?=\{))/i;
const FENCE_LABELS = ['tt-tool', 'json tt-tool', 'tt-tool json'];
const partialMarkerSuffix = (buffer: string): number => {
  const start = buffer.lastIndexOf('```');
  if (start >= 0) {
    const suffix = buffer.slice(start + 3);
    const label = suffix.replace(/[ \t]+/g, ' ').trimStart().toLowerCase();
    if (suffix.length <= 64 && !suffix.includes('\n') && FENCE_LABELS.some(candidate => candidate.startsWith(label) || candidate === label.trimEnd())) return buffer.length - start;
  }
  return buffer.endsWith('``') ? 2 : buffer.endsWith('`') ? 1 : 0;
};

// A native-tool provider can accidentally print the text protocol (or an
// ordinary JSON fence). Request a corrected hop; never execute displayed text.
export function looksLikeUnexecutedToolCall(text: string): boolean {
  return /```[^\n]{0,64}\r?\n\s*\{\s*"(?:name|tool|tool_name)"\s*:\s*"[^"\n]{1,80}"\s*,\s*"(?:input|arguments|args|parameters)"\s*:/.test(text);
}

// Live progress follows only the documented envelope, { "name": …, "input": { … } }.
// The name must be a closed JSON string before a tool starts (a half-written
// name is never announced), and streamed input partials are exact prefixes of
// the input object's own JSON text — never the envelope around it — so an SDK
// that accumulates them reconstructs exactly the arguments that will execute.
const ENVELOPE_NAME = /^\s*\{\s*"name"\s*:\s*"((?:[^"\\]|\\.)*)"/;
const ENVELOPE_INPUT = /^\s*\{\s*"name"\s*:\s*"(?:[^"\\]|\\.)*"\s*,\s*"input"\s*:\s*/;
// Text after the closed name that can still grow into `, "input":`.
const INPUT_KEY_PREFIX = /^\s*(?:,\s*(?:"(?:i(?:n(?:p(?:u(?:t(?:"\s*(?::\s*)?)?)?)?)?)?)?)?)?$/;

type FenceCall = {
	id: string;
	name: string | null;
	started: boolean;
	// index in the fence body where the input object starts; -1 while unknown,
	// -2 once the envelope is known not to stream (another shape or a non-object)
	inputStart: number;
	inputEnd: number;
	scanned: number;
	depth: number;
	inString: boolean;
	escaped: boolean;
	inputEmitted: number;
};

export const createTtToolTextParser = (options: { nextId: () => string; mode: 'execute' | 'drop'; strict?: boolean }): TtToolTextParser => {
	let buffer = '';
	let raw = '';
	let state: 'text' | 'fence' = 'text';
	let body = '';
  let inString = false;
  let escaped = false;
	let current: FenceCall | null = null;
	const calls: Array<{ id: string; name: string; input: unknown }> = [];

	const closedName = (): string | null => {
		const match = ENVELOPE_NAME.exec(body);
		if (!match) return null;
		try {
			const name = JSON.parse(`"${match[1]}"`);
			return typeof name === 'string' && name.trim() ? name.trim() : null;
		} catch {
			return null;
		}
	};

	// Incremental, string-aware scan of the input object: O(new text) per chunk.
	const scanInput = (call: FenceCall) => {
		if (call.inputStart === -1) {
			const match = ENVELOPE_INPUT.exec(body);
			if (match) {
				if (match[0].length >= body.length) return;
				if (body[match[0].length] !== '{') {
					call.inputStart = -2;
					return;
				}
				call.inputStart = match[0].length;
				call.scanned = call.inputStart;
			} else {
				// Called only once the name has closed: wait while what follows it
				// can still become `, "input":`, otherwise this envelope never streams.
				const name = ENVELOPE_NAME.exec(body);
				const rest = name ? body.slice(name[0].length) : '';
				if (!name || !INPUT_KEY_PREFIX.test(rest)) call.inputStart = -2;
				return;
			}
		}
		if (call.inputStart < 0 || call.inputEnd >= 0) return;
		for (let index = call.scanned; index < body.length; index++) {
			const char = body[index];
			if (call.inString) {
				if (call.escaped) call.escaped = false;
				else if (char === '\\') call.escaped = true;
				else if (char === '"') call.inString = false;
			} else if (char === '"') call.inString = true;
			else if (char === '{' || char === '[') call.depth++;
			else if (char === '}' || char === ']') {
				call.depth--;
				if (call.depth === 0) {
					call.inputEnd = index + 1;
					break;
				}
			}
		}
		call.scanned = call.inputEnd >= 0 ? call.inputEnd : body.length;
	};

	const progress = (): LopuProviderEvent[] => {
		if (!current || options.mode === 'drop') return [];
		const out: LopuProviderEvent[] = [];
		if (!current.started) {
			const name = closedName();
			if (name) {
				current.name = name;
				current.started = true;
				out.push({ type: 'tool_use_start', id: current.id, name });
			}
		}
		if (current.started) {
			scanInput(current);
			if (current.inputStart >= 0) {
				const end = current.inputEnd >= 0 ? current.inputEnd : body.length;
				const length = end - current.inputStart;
				if (length > current.inputEmitted) {
					out.push({ type: 'tool_input_delta', id: current.id, name: current.name!, partial: body.slice(current.inputStart + current.inputEmitted, end) });
					current.inputEmitted = length;
				}
			}
		}
		return out;
	};

	const closeFence = (): LopuProviderEvent[] => {
		const out: LopuProviderEvent[] = [];
		const call = current;
		current = null;
		state = 'text';
		if (!call) return out;
		if (options.mode === 'drop') {
			out.push({ type: 'text', text: '(tool call skipped — the tool budget for this turn is spent)' });
			body = '';
			return out;
		}
		if (options.strict !== false) {
			try {
				JSON.parse(body);
			} catch {
				throw new Error('The provider returned incomplete tool arguments.');
			}
		}
		let parsed = parsePartialJson(body);
		// a fence body that arrived JSON-escaped ({\"name\":…} — the reply was a
		// JSON string literal on the wire) decodes to the real object
		if ((!parsed.value || typeof parsed.value !== 'object') && /\\"/.test(body)) {
			try {
				const decoded = JSON.parse(`"${body.replace(/\r?\n/g, '\\n')}"`);
				if (typeof decoded === 'string') parsed = parsePartialJson(decoded);
			} catch {
				// keep the original parse result
			}
		}
		const value = parsed.value && typeof parsed.value === 'object' ? (parsed.value as any) : {};
		// the documented shape is { name, input }; models on text-mode endpoints
		// also reach for OpenAI-ish spellings, so read those too
		const nameCandidate = [value.name, value.tool, value.tool_name, value.function?.name, value.function].find(
			(entry) => typeof entry === 'string' && entry.trim()
		);
		const name = typeof nameCandidate === 'string' ? nameCandidate.trim() : call.name || 'unknown_tool';
		const inputCandidate = [value.input, value.arguments, value.args, value.parameters, value.params, value.function?.arguments].find(
			(entry) => entry !== undefined && entry !== null
		);
		if (options.strict !== false && (!nameCandidate || inputCandidate === undefined || inputCandidate === null || Array.isArray(inputCandidate) || !['object', 'string'].includes(typeof inputCandidate))) throw new Error('The provider returned an invalid tool envelope.');
		const input =
			inputCandidate && typeof inputCandidate === 'object'
				? inputCandidate
				: typeof inputCandidate === 'string'
				? (() => {
						const inner = options.strict !== false ? JSON.parse(inputCandidate) : parsePartialJson(inputCandidate).value;
						if (options.strict !== false && (!inner || typeof inner !== 'object' || Array.isArray(inner))) throw new Error('The provider returned invalid tool arguments.');
						return inner && typeof inner === 'object' ? inner : {};
				  })()
				: {};
		if (!call.started) out.push({ type: 'tool_use_start', id: call.id, name });
		out.push({ type: 'tool_use', id: call.id, name, input });
		calls.push({ id: call.id, name, input });
		body = '';
		return out;
	};

	const push = (chunk: string): LopuProviderEvent[] => {
		raw += chunk;
		buffer += chunk;
		const out: LopuProviderEvent[] = [];
		for (;;) {
			if (state === 'text') {
				const match = FENCE_OPEN.exec(buffer);
				if (match) {
					const before = buffer.slice(0, match.index);
					if (before) out.push({ type: 'text', text: before });
					buffer = buffer.slice(match.index + match[0].length);
					state = 'fence';
					body = '';
          inString = false;
          escaped = false;
					current = { id: options.nextId(), name: null, started: false, inputStart: -1, inputEnd: -1, scanned: 0, depth: 0, inString: false, escaped: false, inputEmitted: 0 };
					continue;
				}
				const hold = partialMarkerSuffix(buffer);
				const emit = buffer.slice(0, buffer.length - hold);
				if (emit) out.push({ type: 'text', text: emit });
				buffer = buffer.slice(buffer.length - hold);
				return out;
			}
      // Backticks inside complete JSON strings are data (for example source
      // code being saved by an Action), never a Markdown closing delimiter.
      let close = -1;
      for (let index = 0; index < buffer.length; index++) {
        const char = buffer[index];
        if (inString) {
          if (escaped) escaped = false;
          else if (char === '\\') escaped = true;
          else if (char === '"') inString = false;
        } else if (char === '"') inString = true;
        else if (buffer.startsWith('```', index)) { close = index; break; }
      }
			if (close === -1) {
				// hold back a possible partial closing marker
				const hold = buffer.endsWith('``') ? 2 : buffer.endsWith('`') ? 1 : 0;
				body += buffer.slice(0, buffer.length - hold);
				buffer = buffer.slice(buffer.length - hold);
				out.push(...progress());
				return out;
			}
			body += buffer.slice(0, close);
			buffer = buffer.slice(close + 3);
			out.push(...progress());
			out.push(...closeFence());
		}
	};

	const finish = (): LopuProviderEvent[] => {
		const out: LopuProviderEvent[] = [];
		if (state === 'text') {
			if (buffer) out.push({ type: 'text', text: buffer });
			buffer = '';
			return out;
		}
		// A complete JSON tool at EOF is safe even if the model omitted only
        // the Markdown closing fence. closeFence still requires strict JSON;
        // incomplete arguments must never become executable partial input.
		// the model was cut off inside a fence — close it with what we have
		body += buffer;
		buffer = '';
		out.push(...progress());
		out.push(...closeFence());
		return out;
	};

	return { push, finish, calls: () => [...calls], rawText: () => raw };
};
