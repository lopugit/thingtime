// Real LopuChatView + store; only HTTP/storage are synthetic. A Claude Code
// style reply reasons for a while before writing: the bubble must show that it
// is alive (elapsed time + the newest reasoning) instead of a frozen
// "Thinking…", then hand over to the tool card as soon as a tool starts.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider, Box, Button, Text } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ThingtimeContext } from '../app/Providers/ThingtimeProvider';
import { LopuChatView } from '../app/components/Lopu/LopuChatView';

Object.defineProperty(window, 'SharedWorker', { value: undefined });
const params = new URLSearchParams(location.search);
const compact = params.get('compact') !== '0';
const tasks = new Map<string, { task: any; output: string }>();
let reply: { body: any; resolve: (response: Response) => void } | undefined;
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
window.fetch = async (input, init) => {
	const url = new URL(String(input), location.origin);
	const path = url.pathname;
	const body = JSON.parse(String(init?.body || '{}'));
	if (path.includes('well-known'))
		return json({
			schemaVersion: 1,
			origin: location.origin,
			features: {
				'api.lopu-chats-reply': { version: '1.26.0' },
				'api.lopu-background-tasks': { version: '1.4.0' }
			}
		});
	if (path.endsWith('/ai/models'))
		return json({
			ok: true,
			models: [{ id: 'claude-opus-5', label: 'Claude Opus 5', provider: 'anthropic', enabled: true, available: true, isDefault: true, efforts: ['xhigh'], speeds: ['normal', 'fast'] }],
			defaults: { model: 'claude-opus-5', effort: 'xhigh', speed: 'fast' },
			providers: { anthropic: { configured: true } }
		});
	if (path.endsWith('/lopu/account')) return json({ ok: true, account: { verified: true, requireVerification: true, balanceMicros: 100000000 } });
	if (path.endsWith('/lopu/chats/reply'))
		return new Promise<Response>((resolve) => {
			reply = { body, resolve };
		});
	if (path.endsWith('/lopu/tasks') && url.searchParams.has('id')) {
		const entry = tasks.get(url.searchParams.get('id')!)!;
		const offset = Number(url.searchParams.get('offset') || 0);
		return json({ ownerId: 'synthetic-thinking', task: entry.task, output: entry.output.slice(offset), offset: entry.output.length, length: entry.output.length });
	}
	return json({ ok: true, ownerId: 'synthetic-thinking', chats: [], messages: [], tasks: [], things: [] });
};
const wait = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (check: () => boolean, label: string) => {
	for (let n = 0; n < 300; n++) {
		if (check()) return;
		await wait();
	}
	throw Error(`Timed out waiting for ${label}`);
};
const assert = (ok: unknown, message: string) => {
	if (!ok) throw Error(message);
};
const field = () => document.querySelector<HTMLTextAreaElement>('[aria-label="Message Lopu"]');
const type = (value: string) => {
	Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), value);
	field()!.dispatchEvent(new Event('input', { bubbles: true }));
};
const send = () => document.querySelector<HTMLButtonElement>('button[aria-label^="Send"]');
const thinking = () => document.querySelector<HTMLElement>('.lopuThinking');
const preview = () => document.querySelector<HTMLElement>('.lopuThinkingPreview');
const line = (event: unknown) => JSON.stringify(event) + '\n';
const REASONING =
	'The request is a builder page: two characters on a couch facing each other, a 0–10 slider labelled IRL Date Rate, ' +
	'vomit emojis below five and hearts plus heart-eyes above it. Saves should go to the owner’s Things even when opened ' +
	'from an anyone-with-the-link share, so the page needs a public form action that writes into the owner’s collection.';

function App() {
	const [result, setResult] = React.useState('Ready');
	const run = async () => {
		try {
			await until(() => !!field() && !field()!.disabled, 'the composer');
			type('Make me an IRL Date Rate builder app 😂');
			await until(() => !!send() && !send()!.disabled, 'Send');
			send()!.click();
			await until(() => !!reply, 'the reply request');
			const pending = reply!;
			reply = undefined;
			const task = { id: pending.body.requestId, requestId: pending.body.requestId, status: 'running', stage: 'Thinking', responseStatus: 200, contentType: 'application/x-ndjson', chatId: 'synthetic-chat' };
			const entry = { task, output: '' };
			tasks.set(task.id, entry);
			pending.resolve(new Response(JSON.stringify({ task }), { status: 202, headers: { 'Content-Type': 'application/json' } }));
			await until(() => !!thinking(), 'the Thinking bubble');
			assert(!preview(), 'A preview appeared before any reasoning streamed');
			entry.output += line({ type: 'meta', chatId: 'synthetic-chat', userMessageId: `u-${task.id}`, requestId: task.id, model: 'claude-opus-5', effort: 'xhigh', speed: 'fast', provider: 'claude', label: 'Claude Opus 5' });
			for (const word of REASONING.split(/(?<= )/)) entry.output += line({ type: 'thinking', text: word });
			await until(() => !!preview()?.textContent?.includes('owner’s collection'), 'the streamed reasoning');
			await until(() => /\d+s/.test(thinking()!.textContent || ''), 'the elapsed time');
			assert(preview()!.textContent!.startsWith('…'), 'Long reasoning was not clipped to its newest tail');
			setResult('THINKING');
			if (params.get('hold') === '1') return;
			entry.output += line({ type: 'tool_use_start', id: 'tool-1', name: 'create_page' });
			entry.output += line({ type: 'tool_input_delta', id: 'tool-1', name: 'create_page', partial: '{"name":"IRL Date Rate"' });
			await until(() => !thinking(), 'the tool card to replace Thinking');
			entry.output += line({ type: 'tool_input_delta', id: 'tool-1', name: 'create_page', partial: ',"blocks":[]}' });
			entry.output += line({ type: 'tool_use', id: 'tool-1', name: 'create_page', input: { name: 'IRL Date Rate', blocks: [] } });
			entry.output += line({ type: 'tool_result', id: 'tool-1', name: 'create_page', ok: true, summary: 'Created page "IRL Date Rate"' });
			entry.output += line({ type: 'delta', text: 'Built it 🦄' });
			entry.output += line({ type: 'done', assistantMessageId: `a-${task.id}`, messages: [], stopReason: 'end_turn' });
			task.status = 'completed';
			await until(() => !!send(), 'the reply to finish');
			setResult('PASS: Thinking shows elapsed time and the newest streamed reasoning, then hands over to the live tool card.');
		} catch (error) {
			setResult('FAIL: ' + String(error));
		}
	};
	React.useEffect(() => {
		if (params.get('auto') === '1') void run();
	}, []);
	return (
		<Box p={3}>
			<Button onClick={() => void run()}>Run thinking regression</Button>
			<Text role="status" data-result={result}>
				{result}
			</Text>
			<Box height="640px" border="1px solid #ddd">
				<ThingtimeContext.Provider value={{ Everything: { thingtime: {}, loading: false } } as any}>
					<LopuChatView compact={compact} showConversations={false} />
				</ThingtimeContext.Provider>
			</Box>
		</Box>
	);
}
const router = createMemoryRouter([
	{
		id: 'root',
		path: '/',
		loader: () => ({ user: { id: 'synthetic-thinking', username: 'synthetic' } }),
		Component: App
	}
]);
createRoot(document.getElementById('root')!).render(
	<ChakraProvider>
		<RouterProvider router={router} />
	</ChakraProvider>
);
