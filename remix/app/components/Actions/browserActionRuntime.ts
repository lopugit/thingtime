import { requestActionPages } from './actionRequestPagination';
import { browserActionMinimumVersion } from '~/schemas/actionRequestPagination';
import { evaluateExpression, type ExpressionContext, type ExpressionLambdaScope } from '~/schemas/actionExpressions';
import { actionRunLimits, actionStepFailure, parseActionRef, sanitizeActionCrystal } from '~/schemas/registry';
import { UNLIMITED, exceedsLimit, featureLimitsFromWire, isUnlimited, tighterLimit, type LimitValue } from '~/api/utils/subscriptions/featureLimits';
import {
	actionHttpEndpoint,
	isReadRequest,
	refusedActionRequest,
	type BrowserExpressionLimits,
	type PreparedBrowserAction
} from '~/schemas/browserActions';

type RequestStep = {
	path: string;
	method: string;
	query: Record<string, unknown>;
	body?: unknown;
	feature: string;
	minimumVersion: string;
	maxResultBytes: LimitValue;
	runtimeVersion?: string;
};
/** `reads`: a request that changes nothing. */
export type BrowserActionTrace = { step: string; op: string; ms: number; status: 'ok' | 'skipped' | 'error'; reads?: true };
export type BrowserActionHost = {
	// The host pins every authenticated request to this identity on the server.
	assertIdentity: (id: string) => void;
	request: (step: RequestStep, actorId: string, signal: AbortSignal) => Promise<unknown>;
	// `caller` is the id of the Action whose step names this one.
	prepare: (action: string, inputs: Record<string, unknown>, actorId: string, signal: AbortSignal, caller: string) => Promise<PreparedBrowserAction>;
	now?: () => number;
	recordStep?: (entry: BrowserActionTrace) => void;
};
// null = unlimited
type Frame = { deadline: LimitValue; remaining: LimitValue; children: LimitValue; maxDepth: LimitValue; nodes: LimitValue; maxListItems: LimitValue };
const spend = (frames: Frame[], field: 'remaining' | 'children', message: string): void => {
	for (const frame of frames) {
		const left = frame[field];
		if (isUnlimited(left)) continue;
		if (left <= 0) endRun(message);
		frame[field] = left - 1;
	}
};
type Budget = { stack: string[]; frames: Frame[]; signal: AbortSignal };
const refuse = (message: string): never => {
	throw new Error(message);
};
// Out of time or budget: this ends the run, also past a step with onError: "continue".
const endRun = (message: string): never => {
	throw Object.assign(new Error(message), { endsRun: true });
};
// A refused request or a child that failed: the only failures onError: "continue" records.
const stepFailed = (error: unknown): never => {
	throw Object.assign(error instanceof Error ? error : new Error('The step failed'), { stepFailed: true });
};
const object = (value: unknown): Record<string, unknown> =>
	value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : refuse('Expected an object');
const read = (root: unknown, path: string[]): unknown => {
	let value = root;
	for (const key of path) {
		if (
			['__proto__', 'constructor', 'prototype'].includes(key) ||
			!value ||
			typeof value !== 'object' ||
			!Object.prototype.hasOwnProperty.call(value, key)
		)
			return undefined;
		value = (value as Record<string, unknown>)[key];
	}
	return value;
};
const truthy = (value: unknown) =>
	typeof value === 'string' ? !!value.trim() && value !== 'false' && value !== '0' : Array.isArray(value) ? !!value.length : !!value;
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value) ?? 'null').byteLength;
// Discovery and injected hosts may not consume the transport signal.
const bounded = <T>(work: Promise<T>, signal: AbortSignal): Promise<T> =>
	new Promise((resolve, reject) => {
		const abort = () => reject(Object.assign(new Error('The action flow timed out'), { endsRun: true }));
		if (signal.aborted) {
			work.catch(() => {});
			abort();
			return;
		}
		signal.addEventListener('abort', abort, { once: true });
		work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
	});

// Shared expression grammar, reference semantics and budgets for all client
// programs. No app names, business record types, credentials, eval, or JSX here.
export async function executeBrowserAction(prepared: PreparedBrowserAction, host: BrowserActionHost, budget?: Budget): Promise<unknown> {
	const checked = sanitizeActionCrystal(prepared.program);
	if (checked.ok === false) return refuse(checked.error);
	if (prepared.status !== 'prepared' || prepared.execution !== 'browser' || checked.crystal.runtime !== 'browser' || !prepared.viewer?.id)
		return refuse('This action was not prepared for browser execution');
	const program = checked.crystal;
	const now = host.now ?? Date.now;
	// The server prepares the program with the account's own tier limits.
	const tier = featureLimitsFromWire(prepared.featureLimits);
	const limits = actionRunLimits(program, tier);
	const own = (program.expressionLimits ?? {}) as BrowserExpressionLimits;
	const timeout = isUnlimited(limits.timeoutMs) ? null : AbortSignal.timeout(limits.timeoutMs);
	const shared = budget ?? { stack: [], frames: [], signal: timeout ?? new AbortController().signal };
	if (!isUnlimited(limits.maxInputBytes) && exceedsLimit(limits.maxInputBytes, bytes(prepared.inputs))) endRun('The action inputs exceed their byte budget');
	if (shared.stack.includes(prepared.actionId) || shared.frames.some((frame, index) => !isUnlimited(frame.maxDepth) && shared.stack.length - index >= frame.maxDepth))
		return endRun('Recursive or overly deep action flow');
	shared.stack.push(prepared.actionId);
	shared.frames.push({
		deadline: isUnlimited(limits.timeoutMs) ? UNLIMITED : now() + limits.timeoutMs,
		remaining: limits.maxOperations,
		children: limits.maxChildActions,
		maxDepth: limits.maxDepth,
		nodes: tighterLimit(own.nodes, tier.actionComputeNodes),
		maxListItems: tighterLimit(own.listItems, tier.actionListItems)
	});
	const signal = timeout ? AbortSignal.any([shared.signal, timeout]) : shared.signal;
	const steps: unknown[] = [];
	const ensure = () => {
		host.assertIdentity(prepared.viewer.id);
		if (signal.aborted || shared.frames.some((frame) => !isUnlimited(frame.deadline) && now() >= frame.deadline)) endRun('The action flow timed out');
	};
	const resolve = (value: unknown, lambda?: ExpressionLambdaScope): unknown => {
		if (typeof value === 'string') {
			if (value.startsWith('$$')) return value.slice(1);
			const ref = parseActionRef(value);
			if (!ref) return value;
			if ('ok' in ref) return refuse(ref.error);
			if (ref.kind === 'input') return read(prepared.inputs, [ref.name]);
			if (ref.kind === 'viewer') return read(prepared.viewer, [ref.field]);
			if (ref.kind === 'app') return prepared.app?.dataFolderId || refuse('This Action uses your app data folder, so run it from its app’s page');
			if (ref.kind === 'now') return new Date(now()).toISOString();
			if (ref.kind === 'item') return lambda ? read(lambda.item, ref.path) : refuse('No current list item');
			if (ref.kind === 'index') return lambda ? lambda.index : refuse('No current list index');
			if (ref.step > steps.length) return refuse('A step cannot read a future result');
			return read(steps[ref.step - 1], ref.path);
		}
		if (Array.isArray(value)) return value.map((item) => resolve(item, lambda));
		if (value && typeof value === 'object') {
			const record = value as Record<string, unknown>;
			if (Object.keys(record).length === 1 && Array.isArray(record.ttExpr)) return evaluateExpression(record.ttExpr, expressions, lambda);
			if (Object.keys(record).length === 1 && Array.isArray(record.ttConcat))
				return record.ttConcat.map((item) => String(resolve(item, lambda) ?? '')).join('');
			return Object.fromEntries(
				Object.entries(record)
					.filter(([key]) => !['__proto__', 'constructor', 'prototype'].includes(key))
					.map(([key, entry]) => [key, resolve(entry, lambda)])
					.filter(([, entry]) => entry !== undefined)
			);
		}
		return value;
	};
	const expressionBudget = {
		get nodes(): LimitValue {
			return tighterLimit(...shared.frames.map((frame) => frame.nodes));
		},
		set nodes(value: LimitValue) {
			const before = this.nodes;
			if (isUnlimited(before) || isUnlimited(value)) return;
			for (const frame of shared.frames) if (!isUnlimited(frame.nodes)) frame.nodes -= before - value;
		}
	};
	const expressions: ExpressionContext = {
		resolve,
		budget: expressionBudget,
		maxListItems: tighterLimit(...shared.frames.map((frame) => frame.maxListItems)),
		maxTextChars: tier.actionComputedTextChars,
		checkpoint: ensure,
		packs: Object.create(null),
		random: Math.random,
		fail: refuse
	};
	try {
		for (const [index, step] of (program.steps as Record<string, any>[]).entries()) {
			ensure();
			spend(shared.frames, 'remaining', 'The action operation budget was exceeded');
			const started = now();
			const trace: BrowserActionTrace = { step: `${shared.stack.join('/')}:${index + 1}`, op: step.op, ms: 0, status: 'error', ...(step.op === 'http.request' && isReadRequest(step.method, step.path) ? { reads: true } : {}) };
			try {
				if (step.when != null && !truthy(resolve(step.when))) {
					steps.push(null);
					trace.status = 'skipped';
					continue;
				}
				let result: unknown;
				let failed = false;
				// `onError: "continue"`: the failure becomes the step's result. The
				// server's refusal stands, and nothing is sent again.
				const recorded = (error: unknown) => {
					const cause = (error ?? {}) as Record<string, unknown>;
					if (step.onError !== 'continue' || !cause.stepFailed || cause.endsRun) throw error;
					ensure(); // a changed account or a cancelled run still ends here
					failed = true;
					return actionStepFailure(String(cause.message ?? ''), cause.status, cause.reason);
				};
				if (step.op === 'http.request') {
					const endpoint = actionHttpEndpoint(step.method, step.path);
					if (!endpoint || !(program.capabilities as any[])?.some((cap) => cap.capability === 'http.request' && cap.endpoints?.includes(endpoint)))
						refuse('Request is outside this action’s declared endpoints');
					const request = async (query: Record<string, unknown>, page = 1) => {
						ensure();
						if (page > 1) spend(shared.frames, 'remaining', 'The action operation budget was exceeded');
						const started = now();
						const pageTrace: BrowserActionTrace = { ...trace, step: `${trace.step}.page.${page}` };
						try {
							const body = resolve(step.body);
							const refused = refusedActionRequest(step.path, body, step.method);
							if (refused) refuse(refused);
							const response = await bounded(
								host.request(
									{
										path: step.path,
										method: step.method,
										query,
										...(step.body === undefined ? {} : { body }),
										feature: step.feature,
										minimumVersion: step.minimumVersion,
										maxResultBytes: limits.maxResultBytes,
										runtimeVersion: browserActionMinimumVersion(program)
									},
									prepared.viewer.id,
									signal
								),
								signal
							).catch(stepFailed);
							ensure();
							pageTrace.status = 'ok';
							return response;
						} finally {
							if (page > 1) {
								pageTrace.ms = now() - started;
								host.recordStep?.(pageTrace);
							}
						}
					};
					const query = object(resolve(step.query ?? {}));
					result = await (step.pagination ? requestActionPages({ ...step.pagination, maxPages: tighterLimit(step.pagination.maxPages, tier.actionRequestPages) ?? undefined, maxItems: tighterLimit(step.pagination.maxItems, tier.actionRequestItems) ?? undefined }, query, request, limits.maxResultBytes) : request(query)).catch(recorded);
				} else if (step.op === 'actions.invoke' || step.op === 'each') {
					if (!(program.capabilities as any[])?.some((cap) => cap.capability === 'actions.invoke' && cap.actions?.includes(step.action)))
						refuse('Child action is outside this action’s allowlist');
					const invoke = async (lambda?: ExpressionLambdaScope) => {
						ensure();
						spend(shared.frames, 'children', 'The child action budget was exceeded');
						const inputs = object(resolve(step.inputs ?? {}, lambda));
						const child = await bounded(host.prepare(step.action, inputs, prepared.viewer.id, signal, prepared.actionId), signal).catch(stepFailed);
						ensure();
						if (child.viewer.id !== prepared.viewer.id) endRun('Account changed while preparing the child action');
						return executeBrowserAction(child, host, { ...shared, signal }).catch(stepFailed);
					};
					if (step.op === 'each') {
						const list = resolve(step.list);
						if (!Array.isArray(list)) refuse('Each needs a list');
						// Refuse before the first child instead of reporting a partial
						// operation as success. Authors can explicitly slice a batch.
						if (exceedsLimit(tighterLimit(step.max, tier.actionEachItems), (list as unknown[]).length)) refuse('Each list exceeds its item budget');
						const results: unknown[] = [];
						for (const [position, item] of (list as unknown[]).entries()) {
							results.push((await invoke({ item, index: position }).catch(recorded)) ?? null);
							if (!isUnlimited(limits.maxResultBytes) && exceedsLimit(limits.maxResultBytes, bytes(results))) endRun('The action result exceeds its byte budget');
						}
						result = results;
					} else result = await invoke().catch(recorded);
				} else if (step.op === 'compute' || step.op === 'return') result = resolve(step.value) ?? null;
				else if (step.op === 'fail') return refuse(String(resolve(step.message) || 'Action refused'));
				else return refuse('Unsupported browser action step');
				ensure();
				if (!isUnlimited(limits.maxResultBytes) && exceedsLimit(limits.maxResultBytes, bytes(result))) endRun('The action result exceeds its byte budget');
				steps.push(result);
				if (!failed) trace.status = 'ok';
				if (step.op === 'return') return result;
			} finally {
				trace.ms = now() - started;
				host.recordStep?.(trace);
			}
		}
		return steps.at(-1) ?? null;
	} finally {
		shared.stack.pop();
		shared.frames.pop();
	}
}
