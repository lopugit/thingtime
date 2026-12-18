import { AI_TASK_HEADER, AI_TASK_OWNER_HEADER, AI_TASK_PATH, type AiBackgroundTask } from '~/api/utils/lopu/backgroundTaskCore';
import { createLopuExchangeRecorder, createLopuStreamMasker, lopuTaskPollBody, maskLopuJsonSecrets, type LopuHttpExchange } from './lopuHttpTraceCore';
// `trace` opts this run into `http` frames (the Lopu network inspector). It is
// only set by a page that understands them, so an older page attached to a
// newer worker (or the reverse) never receives a frame it cannot read.
export type AiTaskRequest = { url: string; method: string; headers: Record<string, string>; body?: string; requestId: string; ownerId: string; trace?: boolean };
export type AiTaskFrame =
	| { type: 'head'; retryAfter?: string | null; status: number; contentType: string; task: AiBackgroundTask }
	| { type: 'chunk'; text: string }
	| { type: 'end' }
	| { type: 'error'; message: string }
	// one request/response this observer made (masked; re-sent under the same id as it progresses)
	| { type: 'http'; exchange: LopuHttpExchange };
class TaskObserverEnded extends Error {}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
// SharedWorker and direct fallback use this exact transport. Network retries
// reuse the immutable operation id; polling never repeats a provider request.
export const observeAiTask = async (input: AiTaskRequest, emit: (frame: AiTaskFrame) => void, fetcher: typeof fetch = fetch, wait: (ms: number) => Promise<unknown> = pause) => {
	const ownerHeaders = { [AI_TASK_OWNER_HEADER]: input.ownerId };
	const headers = { ...input.headers, ...ownerHeaders, [AI_TASK_HEADER]: input.requestId };
	const record = input.trace ? createLopuExchangeRecorder((exchange) => emit({ type: 'http', exchange })) : null;
	const maskOutput = createLopuStreamMasker();
	let task: AiBackgroundTask | undefined;
	for (let attempt = 0; attempt < 3; attempt++) {
		const traced = record?.('start', input.method, input.url, { headers, body: input.body ?? null });
		try {
			const response = await fetcher(input.url, { method: input.method, headers, body: input.body, credentials: 'include' });
			if (response.status !== 202) {
				const text = await response.text();
				traced?.respond(response, maskLopuJsonSecrets(text));
				emit({ type: 'head', status: response.status, retryAfter: response.headers.get('Retry-After'), contentType: response.headers.get('content-type') || 'application/json', task: null as any });
				emit({ type: 'chunk', text });
				emit({ type: 'end' });
				return;
			}
			const text = await response.text();
			traced?.respond(response, maskLopuJsonSecrets(text));
			const result = JSON.parse(text);
			task = result.task;
			if (!task?.id) throw new Error('The task could not be identified.');
			break;
		} catch (error) {
			traced?.fail(error);
			if (attempt === 2) throw error;
			await wait(500 * (attempt + 1));
		}
	}
	if (!task) throw new Error('The task could not be started.');
	let offset = 0,
		head = false,
		failures = 0;
	for (;;) {
		const url = `${AI_TASK_PATH}?id=${encodeURIComponent(task.id)}&offset=${offset}`;
		const traced = record?.('poll', 'GET', url, { headers: ownerHeaders });
		try {
			const response = await fetcher(url, {
				credentials: 'include',
				headers: ownerHeaders,
				cache: 'no-store'
			});
			if (!response.ok) {
				if (traced) traced.respond(response, maskLopuJsonSecrets(await response.text().catch(() => '')));
				// Authentication changes detach this observer; the accepted job continues.
				if (response.status >= 400 && response.status < 500 && response.status !== 429) throw new TaskObserverEnded('This task belongs to another session or is unavailable.');
				throw new Error('Task status is temporarily unavailable.');
			}
			const text = await response.text();
			const result = JSON.parse(text);
			// every slice goes through the stream masker in order, emitted or not,
			// so a secret split across two reads is still masked in both
			if (traced) traced.respond(response, lopuTaskPollBody(result, typeof result?.output === 'string' ? maskOutput(result.output) : null));
			if (result.ownerId !== input.ownerId) throw new TaskObserverEnded('The active account changed.');
			task = result.task;
			failures = 0;
			if (!head && task!.responseStatus !== null) {
				emit({ type: 'head', status: task!.responseStatus!, contentType: task!.contentType, retryAfter: task!.retryAfter, task: task! });
				head = true;
			}
			if (head && result.output) emit({ type: 'chunk', text: result.output });
			offset = result.offset;
			if (task!.status !== 'running' && offset >= result.length) {
				if (!head) throw new TaskObserverEnded(task!.error || 'This task stopped before replying.');
				if (task!.status === 'needs-attention' && !task!.contentType.includes('json')) throw new TaskObserverEnded(task!.error || 'Task interrupted.');
				emit({ type: 'end' });
				return;
			}
			if (offset < result.length) continue;
		} catch (error) {
			// a response that arrived keeps its status; the failure is noted beside it
			traced?.fail(error);
			if (error instanceof TaskObserverEnded) throw error;
   failures++;
		}
		await wait(Math.min(30_000, 1000 * 2 ** Math.min(failures, 5)));
	}
};
