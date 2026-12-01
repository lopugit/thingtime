// Real ShareMessageDestination + people search + New message modal +
// LopuChatView + store + uploader; only HTTP and the native share host are
// synthetic. Open /scripts/share-lopu.browser.html (add ?recover=1 for the
// interrupted-submission path) and press Run.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider, Box, Button, Text } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ThingtimeContext } from '../app/Providers/ThingtimeProvider';
import { ShareMessageDestination } from '../app/components/Messenger/ShareMessageDestination';

Object.defineProperty(window, 'SharedWorker', { value: undefined });
const VIEWER = 'synthetic-share-lopu';
const DIRECT_ID = 'lopu-chat-synthetic-direct';
const recover = new URLSearchParams(location.search).has('recover');
// ?many=1 shares 25 files: more than the old ten-file ceiling.
const many = new URLSearchParams(location.search).has('many');
const lopuSource = { access: 'lopu', provider: 'lopu', sourceId: 'lopu', label: 'Lopu', connector: 'thingtime', readOnly: false };
const directChat = {
	id: DIRECT_ID, chatType: 'group', name: 'Lopu', topic: 'Lopu, the Thingtime assistant', communityId: null, sectionId: null, channelVisibility: null,
	createdBy: VIEWER, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
	externalSource: { ...lopuSource, direct: true }, myMember: { role: 'owner', state: 'active', muted: false }, members: null, memberCount: 1, unreadCount: 0, lastMessage: null,
	lopu: { model: null, effort: null, speed: null, providerId: null, turns: 0, lastModel: null, accessMode: 'ask' }
};
const personChat = {
	id: 'person-dm', chatType: 'dm', name: null, topic: null, communityId: null, sectionId: null, channelVisibility: null, createdBy: VIEWER,
	createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', externalSource: null, myMember: { role: 'member', state: 'active', muted: false },
	members: [{ userId: 'u-etta', role: 'member', state: 'active', profile: { id: 'u-etta', username: 'etta', displayName: 'etta' } }], memberCount: 2, unreadCount: 0,
	lastMessage: { id: 'm1', authorId: 'u-etta', authorName: 'etta', text: 'See you soon', deleted: false, systemType: null, attachmentCount: 0, createdAt: '2026-11-01T00:00:00.000Z', externalSource: null }
};
const RECOVERED_REQUEST = 'share-message:recovered-synthetic-operation';
const log = { opens: [] as any[], replies: [] as any[], journal: [] as any[], sent: [] as any[], notebookListed: false };
let directExists = recover;
let reply: { body: any; resolve: (response: Response) => void } | undefined;
const tasks = new Map<string, any>();
const files = new Map<string, any>();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const features = Object.fromEntries(['api.lopu-chats:1.8.0', 'api.chats-messages:1.8.0', 'api.chats-react:1.0.3', 'api.chats-messages-edit:1.2.0', 'api.attachment-uploads:1.12.0',
	'api.attachment-upload-complete:1.9.0', 'api.lopu-chats-reply:1.24.0', 'api.lopu-background-tasks:1.3.0', 'api.ai-models:1.10.0', 'api.lopu-account:1.0.0']
	.map(entry => entry.split(':')).map(([feature, version]) => [feature, { version }]));
window.fetch = async (input, init) => {
	const url = new URL(String(input), location.origin);
	const path = url.pathname;
	const body = JSON.parse(String(init?.body || '{}'));
	if (path.includes('well-known')) return json({ schemaVersion: 1, origin: location.origin, features });
	if (path === '/api/v1/chats') return json({ ok: true, chats: directExists ? [directChat, personChat, { ...directChat, id: 'lopu-chat-notebook', name: 'Notebook', externalSource: lopuSource }] : [personChat, { ...directChat, id: 'lopu-chat-notebook', name: 'Notebook', externalSource: lopuSource }], requestsCount: 0, totalUnread: 0 });
	if (path === '/api/v1/users/search') return json({ ok: true, users: [{ id: 'u-lopu', username: 'lopu', displayName: 'Nikk' }, { id: 'u-lopu2', username: 'lopu2', displayName: 'lopu2' }] });
	if (path === '/api/v1/lopu/chats' && init?.method === 'POST') {
		log.opens.push(body);
		const existing = directExists;
		directExists = true;
		return json({ ok: true, chat: directChat, existing });
	}
	if (path === '/api/v1/lopu/chats') return json({ ok: true, chats: directExists ? [directChat] : [] });
	if (path === '/api/v1/chats/get') return url.searchParams.get('id') === DIRECT_ID ? json({ ok: true, chat: directChat }) : json({ ok: true, chat: personChat });
	if (path === '/api/v1/chats/messages')
		return json({ ok: true, members: [], nextCursor: null, messages: recover && url.searchParams.get('chatId') === DIRECT_ID ? [{
			id: 'msg_recovered_persisted', chatId: DIRECT_ID, authorId: VIEWER, author: null, text: 'Recovered shared text', attachments: [], deleted: false, editedAt: null,
			threadRootId: null, replyToId: null, replyTo: null, systemType: null, systemMeta: null, reactionCounts: {}, viewerReactions: [], threadCount: 0, threadLastAt: null,
			createdAt: '2026-12-01T00:00:01.000Z', externalSource: null, lopu: { role: 'user', requestId: RECOVERED_REQUEST, segmentIndex: 0, segmentCount: 1 }
		}] : [] });
	if (path.endsWith('/uploads')) { files.set(body.requestId, body); return json({ upload: { id: body.requestId, partSizeBytes: 5242880, partCount: 1 } }); }
	if (path.endsWith('/parts')) return json({ parts: [{ partNumber: 1, url: '/synthetic-storage', headers: {} }] });
	if (path.endsWith('/complete')) {
		const file = files.get(body.uploadId);
		return json({ attachment: { id: body.uploadId, name: file.filename, size: file.sizeBytes, contentType: file.contentType, mediaKind: 'file' } });
	}
	if (path.endsWith('/ai/models'))
		return json({ ok: true, models: [{ id: 'synthetic-model', label: 'Synthetic model', provider: 'openai', enabled: true, available: true, isDefault: true, efforts: ['low'], speeds: ['normal'] }],
			defaults: { model: 'synthetic-model', effort: 'low', speed: 'normal' }, providers: { openai: { configured: true } } });
	if (path.endsWith('/lopu/account')) return json({ ok: true, account: { verified: true, requireVerification: true, balanceMicros: 100000000 } });
	if (path.endsWith('/lopu/chats/reply')) { log.replies.push(body); return new Promise<Response>(resolve => { reply = { body, resolve }; }); }
	if (path.endsWith('/lopu/tasks') && url.searchParams.has('id')) {
		const entry = tasks.get(url.searchParams.get('id')!);
		const offset = Number(url.searchParams.get('offset') || 0);
		return json({ ownerId: VIEWER, task: entry.task, output: entry.output.slice(offset), offset: entry.output.length, length: entry.output.length });
	}
	return json({ ok: true, ownerId: VIEWER, chats: [], messages: [], tasks: [], things: [], emojis: [] });
};
class UploadXhr {
	status = 200;
	upload = { onprogress: null };
	onload?: () => void;
	open() {}
	setRequestHeader() {}
	send() { queueMicrotask(() => this.onload?.()); }
	abort() {}
}
window.XMLHttpRequest = UploadXhr as any;
const wait = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));
const until = async (check: () => boolean, what: string) => {
	for (let n = 0; n < 300; n++) { if (check()) return; await wait(); }
	throw Error('Timed out waiting for ' + what);
};
const assert = (ok: unknown, message: string) => { if (!ok) throw Error(message); };
const setValue = (element: HTMLInputElement | HTMLTextAreaElement, value: string) => {
	const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
	Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value);
	element.dispatchEvent(new Event('input', { bubbles: true }));
};
const byPlaceholder = (text: string) => document.querySelector<HTMLInputElement>(`input[placeholder="${text}"]`);
const lopuField = () => document.querySelector<HTMLTextAreaElement>('[aria-label="Message Lopu"]');
const sendButton = () => document.querySelector<HTMLButtonElement>('button[aria-label^="Send"]');
const shareFile = new File(['Synthetic shared bytes'], 'shared-photo.txt', { type: 'text/plain' });
const manyFiles = Array.from({ length: 25 }, (_, index) => new File([`Synthetic shared bytes ${index}`], `shared-${index}.txt`, { type: 'text/plain' }));
const SHARE_ID = 'synthetic-share-1';

function App() {
	const [result, setResult] = React.useState('Ready');
	const files = React.useMemo(() => (many ? manyFiles : [shareFile]), []);
	const run = async () => {
		try {
			if (recover) {
				await until(() => log.sent.length === 1, 'recovered completion');
				assert(log.sent[0].messageId === 'msg_recovered_persisted' && log.sent[0].requestId === RECOVERED_REQUEST && log.sent[0].chatId === DIRECT_ID, 'Recovery reported the wrong row');
				assert(log.replies.length === 0, 'Recovery resent a persisted share');
				setResult('PASS: a recovered share whose row already persisted completes without resending.');
				return;
			}
			const search = byPlaceholder('Search people or Lopu to message…');
			assert(search, 'Share inbox search does not offer Lopu');
			assert(!document.body.textContent?.includes('Notebook'), 'A non-direct Lopu notebook was offered as a share destination');
			// New message → type Lopu → Add → Start chat
			const newMessage = [...document.querySelectorAll('button')].find(button => button.textContent === 'New message');
			newMessage!.click();
			await until(() => !!byPlaceholder('Search people or Lopu…'), 'New message modal');
			setValue(byPlaceholder('Search people or Lopu…')!, 'Lopu');
			await until(() => !!document.querySelector('[data-testid="new-message-lopu"]') && document.body.textContent!.includes('@lopu2'), 'Lopu and people results');
			(document.querySelector('[aria-label="Add Lopu"]') as HTMLButtonElement).click();
			await until(() => document.body.textContent!.includes('Your one-to-one chat with Lopu'), 'Lopu chip');
			assert(!document.body.textContent!.includes('@lopu2'), 'People stayed addable alongside Lopu');
			const start = [...document.querySelectorAll('button')].find(button => button.textContent?.startsWith('Start chat'))!;
			start.click();
			await until(() => !!document.querySelector('[data-testid="share-lopu-chat"]') && (document.querySelector('[data-testid="share-lopu-chat"]') as HTMLElement).checkVisibility(), 'direct Lopu chat');
			assert(log.opens.length === 1 && log.opens[0].direct === true, 'Start chat did not open the direct Lopu chat');
			await until(() => lopuField()?.value === 'Look at this https://example.invalid/shared', 'shared text in the Lopu composer');
			await until(() => (many ? manyFiles : [shareFile]).every(file => document.body.textContent!.includes(file.name)), 'every shared file in the Lopu uploader');
			assert(!document.body.textContent!.includes('Build me a landing page hero'), 'Suggestion chips would send the share under unrelated text');
			assert(!document.querySelector('[aria-label="Attach current page"]'), 'The share sheet offered itself as Lopu page context');
			await until(() => !!sendButton() && !sendButton()!.disabled, 'Send enabled after upload');
			sendButton()!.click();
			await until(() => !!reply, 'reply request');
			assert(log.journal.length === 1, 'Share was sent without journaling the operation');
			const [targetId, operationId, payload] = log.journal[0];
			assert(targetId === DIRECT_ID, 'Journal recorded the wrong destination');
			assert(operationId.startsWith('share-message:') && reply!.body.requestId === operationId, 'Reply did not reuse the journaled operation id');
			const expected = many ? manyFiles.length : 1;
			assert(payload.attachmentIds.length === expected && reply!.body.attachmentIds?.length === expected, `Expected ${expected} shared files on the turn, got ${reply!.body.attachmentIds?.length}`);
			assert(reply!.body.chatId === DIRECT_ID && reply!.body.text === 'Look at this https://example.invalid/shared', 'Reply went to the wrong chat or text');
			assert(!reply!.body.context?.route, 'Share sheet route leaked into Lopu page context');
			assert(log.sent.length === 0, 'Share completed before Lopu persisted it');
			const pending = reply!;
			reply = undefined;
			const task = { id: pending.body.requestId, requestId: pending.body.requestId, status: 'running', responseStatus: 200, contentType: 'application/x-ndjson', chatId: DIRECT_ID };
			tasks.set(task.id, { task, output: JSON.stringify({ type: 'meta', chatId: DIRECT_ID, userMessageId: 'msg_persisted_share', requestId: pending.body.requestId }) + '\n' });
			pending.resolve(new Response(JSON.stringify({ task }), { status: 202, headers: { 'Content-Type': 'application/json' } }));
			await until(() => log.sent.length === 1, 'share completion');
			assert(log.sent[0].messageId === 'msg_persisted_share' && log.sent[0].chatId === DIRECT_ID && log.sent[0].requestId === operationId, 'Completion reported the wrong row');
			setResult((many ? `PASS (${manyFiles.length} files): ` : 'PASS: ') + 'Lopu offered in search and New message (exclusive pick); direct chat opened; shared text and file seeded; journaled operation id reused by the turn; completion reported on Lopu’s persisted row.');
		} catch (error) {
			setResult('FAIL: ' + String(error));
		}
	};
	const initialSubmission = recover ? { targetId: DIRECT_ID, operationId: RECOVERED_REQUEST, recoveryPayload: JSON.stringify({ requestId: RECOVERED_REQUEST, text: 'Recovered shared text', attachmentIds: [], attachments: [] }) } : undefined;
	return (
		<Box p={3} maxW="900px" mx="auto">
			<Button onClick={() => void run()} data-testid="run">Run share-to-Lopu regression</Button>
			<Text role="status" data-testid="result" whiteSpace="normal">{result}</Text>
			<Box height="760px" border="1px solid #ddd">
				<ThingtimeContext.Provider value={{ Everything: { thingtime: {}, loading: false } } as any}>
					<ShareMessageDestination shareId={SHARE_ID} text="Look at this https://example.invalid/shared" files={files}
						beforeSubmit={async (...entry) => { log.journal.push(entry); }} initialSubmission={initialSubmission}
						onSent={result => { log.sent.push(result); }} />
				</ThingtimeContext.Provider>
			</Box>
		</Box>
	);
}
const router = createMemoryRouter([{
	id: 'root', path: '/',
	loader: () => ({ user: { id: VIEWER, username: 'synthetic', privateUploadsEnabled: true, publicUploadsEnabled: true, storage: { remainingBytes: 10000000, status: 'ready' } } }),
	Component: App
}]);
createRoot(document.getElementById('root')!).render(<ChakraProvider><RouterProvider router={router} /></ChakraProvider>);
